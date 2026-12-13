import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { lerPaginado, type LeituraPaginada } from "@/lib/db/paginar";
import {
  MAX_BYTES_COTA,
  chaveRodovia,
  decodificarCsv,
  lerCsvCota,
  lerPlanilhaCota,
  resumirCobertura,
  type CoberturaRodovia,
  type ProblemaCota,
} from "@/lib/domain/sondagem/cota";

/**
 * Cota do terreno por marco da malha — SPECS §Sondagens §3.6/§3.9, T-193 Task 10.
 *
 * Tudo pelo client RLS: `malha_cota_write` e o update de `sondagem` deixam o admin
 * do tenant gravar, então não há motivo para a conexão do dono aqui. A action já
 * conferiu admin + concessão visível. O arquivo é SEMPRE relido e reanalisado no
 * servidor — nada vindo do cliente além dos bytes do CSV é confiado.
 */

export type FonteCota = "mdt_anadem" | "topografia_projeto";

/** Teto de páginas da leitura paginada (lib/db/paginar.ts: 500 linhas, até a página vazia). */
const MAX_PAGINAS = 500;
const LOTE_UPSERT = 500;
const AMOSTRA_SEM_MARCO = 20;
const MAX_ERROS_RELATORIO = 50;

/** `null` em erro ou ao estourar o teto de páginas: leitura pela metade nunca vira diff. */
async function lerTodas<T>(r: Promise<LeituraPaginada<T>>, contexto: string): Promise<T[] | null> {
  const lida = await r;
  if (lida.ok) return lida.rows;
  logger.warn({ err: lida.error }, contexto);
  return null;
}

interface Marco {
  id: string;
  rodovia: string;
  km: number;
  rodovia_coincidente: string | null;
  km_coincidente: number | null;
}

async function lerMarcos(projetoId: string): Promise<Marco[] | null> {
  const supabase = await createServerClient();
  const linhas = await lerTodas(
    lerPaginado<Record<string, unknown>>(
      () => supabase.from("malha_marco").select("id, rodovia, km, rodovia_coincidente, km_coincidente").eq("projeto_id", projetoId),
      ["rodovia", "km", "id"],
      { maxPaginas: MAX_PAGINAS }
    ),
    "[sondagem.cota_malha.lerMarcos]"
  );
  if (!linhas) return null;
  return linhas.map((l) => ({
    id: l.id as string,
    rodovia: l.rodovia as string,
    km: Number(l.km),
    rodovia_coincidente: (l.rodovia_coincidente as string | null) ?? null,
    km_coincidente: l.km_coincidente === null || l.km_coincidente === undefined ? null : Number(l.km_coincidente),
  }));
}

async function lerCotas(projetoId: string, fonte?: FonteCota): Promise<{ malha_marco_id: string; fonte: string }[] | null> {
  const supabase = await createServerClient();
  return lerTodas(
    lerPaginado<{ malha_marco_id: string; fonte: string }>(
      () => {
        const q = supabase.from("malha_cota").select("malha_marco_id, fonte").eq("projeto_id", projetoId);
        return fonte ? q.eq("fonte", fonte) : q;
      },
      ["id"],
      { maxPaginas: MAX_PAGINAS }
    ),
    "[sondagem.cota_malha.lerCotas]"
  );
}

const chaveEndereco = (rodovia: string, km: number) => `${chaveRodovia(rodovia)}|${km.toFixed(3)}`;

export interface RelatorioCota {
  linhas: number;
  inserir: number;
  atualizar: number;
  semMarco: number;
  /** Primeiros endereços sem marco (até 20). */
  semMarcoAmostra: string[];
  /** Erros que bloqueiam a linha (primeiros 50) e o total. */
  erros: ProblemaCota[];
  errosTotal: number;
}

interface Plano {
  relatorio: RelatorioCota;
  gravar: { malha_marco_id: string; cota_m: number }[];
}

type Resultado<T> = ({ ok: true } & T) | { ok: false; error: string };

async function planejar(projetoId: string, fonte: FonteCota, bytes: Uint8Array): Promise<Resultado<{ plano: Plano }>> {
  if (bytes.byteLength === 0) return { ok: false, error: "O arquivo está vazio." };
  if (bytes.byteLength > MAX_BYTES_COTA) return { ok: false, error: "Arquivo acima de 10 MB." };

  const csv = lerCsvCota(decodificarCsv(bytes));
  const erros: ProblemaCota[] = [...csv.problemas];
  if (csv.problemas.length) return { ok: true, plano: vazio(erros, 0) };
  const lido = lerPlanilhaCota(csv.linhas);
  erros.push(...lido.problemas);
  if (lido.problemas.some((p) => p.codigo === "limite")) return { ok: true, plano: vazio(erros, csv.linhas.length) };

  const marcos = await lerMarcos(projetoId);
  if (!marcos) return { ok: false, error: "Falha ao ler a malha da concessão. Nada foi analisado; tente novamente." };
  const existentes = await lerCotas(projetoId, fonte);
  if (!existentes) return { ok: false, error: "Falha ao ler as cotas já gravadas. Nada foi analisado; tente novamente." };
  const jaTem = new Set(existentes.map((c) => c.malha_marco_id));

  const porEndereco = new Map<string, string>();
  for (const m of marcos) {
    porEndereco.set(chaveEndereco(m.rodovia, m.km), m.id);
    if (m.rodovia_coincidente !== null && m.km_coincidente !== null) {
      porEndereco.set(chaveEndereco(m.rodovia_coincidente, m.km_coincidente), m.id);
    }
  }

  const gravar: Plano["gravar"] = [];
  const vistos = new Map<string, number>();
  const semMarco: string[] = [];
  let inserir = 0;
  let atualizar = 0;
  lido.pontos.forEach((p, i) => {
    const id = porEndereco.get(chaveEndereco(p.rodovia, p.km));
    if (!id) {
      semMarco.push(`${p.rodovia} km ${p.km.toFixed(3)}`);
      return;
    }
    const antes = vistos.get(id);
    if (antes !== undefined) {
      // Os dois endereços de um marco coincidente apontam o mesmo registro.
      erros.push({
        linha: lido.linhaDe[i],
        nivel: "erro",
        codigo: "duplicado",
        mensagem: `${p.rodovia} km ${p.km} é o mesmo marco da linha ${antes} (endereço coincidente). Deixe uma só.`,
      });
      return;
    }
    vistos.set(id, lido.linhaDe[i]);
    gravar.push({ malha_marco_id: id, cota_m: p.cota_m });
    if (jaTem.has(id)) atualizar++;
    else inserir++;
  });

  erros.sort((a, b) => a.linha - b.linha);
  return {
    ok: true,
    plano: {
      gravar,
      relatorio: {
        linhas: csv.linhas.length,
        inserir,
        atualizar,
        semMarco: semMarco.length,
        semMarcoAmostra: semMarco.slice(0, AMOSTRA_SEM_MARCO),
        erros: erros.slice(0, MAX_ERROS_RELATORIO),
        errosTotal: erros.length,
      },
    },
  };
}

function vazio(erros: ProblemaCota[], linhas: number): Plano {
  return {
    gravar: [],
    relatorio: {
      linhas,
      inserir: 0,
      atualizar: 0,
      semMarco: 0,
      semMarcoAmostra: [],
      erros: erros.slice(0, MAX_ERROS_RELATORIO),
      errosTotal: erros.length,
    },
  };
}

/** Passo 1: relatório sem gravar nada. */
export async function analisarCota(projetoId: string, fonte: FonteCota, bytes: Uint8Array): Promise<Resultado<{ relatorio: RelatorioCota }>> {
  const r = await planejar(projetoId, fonte, bytes);
  return r.ok ? { ok: true, relatorio: r.plano.relatorio } : r;
}

export interface ResultadoImportacao {
  relatorio: RelatorioCota;
  gravados: number;
  /** `null` quando a função SQL falhou: os furos NÃO foram recalculados (ver `avisoRecalculo`). */
  furosAtualizados: number | null;
  avisoRecalculo: string | null;
}

/**
 * Passo 2: relê e reanalisa o arquivo, grava os pontos (upsert em
 * `(malha_marco_id, fonte)`, lotes de 500) e recalcula as cotas de boca dos furos.
 * Arquivo com QUALQUER linha com erro é recusado inteiro (nada é gravado); sem
 * nenhuma linha casada com marco também não há o que gravar.
 */
export async function importarCota(
  projetoId: string,
  tenantId: string,
  fonte: FonteCota,
  fonteRef: string | null,
  bytes: Uint8Array
): Promise<Resultado<{ resultado: ResultadoImportacao }>> {
  const r = await planejar(projetoId, fonte, bytes);
  if (!r.ok) return r;
  const { plano } = r;
  if (plano.relatorio.errosTotal > 0) {
    return {
      ok: false,
      error: `O arquivo tem ${plano.relatorio.errosTotal} linha(s) com erro. Nada foi gravado: corrija o arquivo e envie de novo.`,
    };
  }
  if (plano.gravar.length === 0) return { ok: false, error: "Nenhuma linha casou com um marco da malha; nada a gravar." };

  const supabase = await createServerClient();
  let gravados = 0;
  for (let i = 0; i < plano.gravar.length; i += LOTE_UPSERT) {
    const lote = plano.gravar.slice(i, i + LOTE_UPSERT).map((g) => ({
      ...g,
      tenant_id: tenantId,
      projeto_id: projetoId,
      fonte,
      fonte_ref: fonteRef,
    }));
    const { error } = await supabase.from("malha_cota").upsert(lote, { onConflict: "malha_marco_id,fonte" });
    if (error) {
      logger.error({ err: error }, "[sondagem.cota_malha.upsert]");
      return {
        ok: false,
        error: `Falha ao gravar (${gravados} de ${plano.gravar.length} pontos já gravados). Reenvie o mesmo arquivo: a gravação é idempotente.`,
      };
    }
    gravados += lote.length;
  }

  const rec = await recalcularCotas(projetoId);
  return {
    ok: true,
    resultado: {
      relatorio: plano.relatorio,
      gravados,
      furosAtualizados: rec.ok ? rec.furosAtualizados : null,
      avisoRecalculo: rec.ok ? null : rec.error,
    },
  };
}

/**
 * Recalcula a cota de boca dos furos da concessão numa única função SQL
 * (migration 0099, security invoker: vale a RLS de quem chama). Só furos sem cota
 * ou com cota ESTIMADA (`mdt`/`topografia_projeto`) mudam; `levantamento_rn`,
 * `arbitraria` e o status do furo nunca. Chamar de novo é seguro (idempotente).
 */
export async function recalcularCotas(projetoId: string): Promise<{ ok: true; furosAtualizados: number } | { ok: false; error: string }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("sondagem_recalcular_cotas", { p_projeto: projetoId });
  if (error) {
    logger.error({ err: error }, "[sondagem.cota_malha.recalcular]");
    return {
      ok: false,
      error:
        "As cotas do terreno foram importadas, mas as cotas de boca dos furos NÃO foram recalculadas. Use “Recalcular cotas dos furos” para tentar de novo, sem reenviar o arquivo.",
    };
  }
  return { ok: true, furosAtualizados: Number(data ?? 0) };
}

export async function coberturaDaConcessao(projetoId: string): Promise<{ cobertura: CoberturaRodovia[]; erro: boolean }> {
  const [marcos, cotas] = await Promise.all([lerMarcos(projetoId), lerCotas(projetoId)]);
  if (!marcos || !cotas) return { cobertura: [], erro: true };
  return { cobertura: resumirCobertura(marcos, cotas), erro: false };
}
