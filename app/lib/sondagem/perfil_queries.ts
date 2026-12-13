import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { lerPaginado } from "@/lib/db/paginar";
import type { CamadaPerfil, FuroPerfil } from "@/lib/domain/sondagem/perfil";
import { numerificar } from "./queries";
import type { SondagemDetalhe, SondagemUnidadeRow } from "./schema";

/**
 * Entrada do perfil longitudinal — SPECS-Pavicycle.studio.md §Sondagens §6.
 * Lê pelo client RLS os furos de um trecho (rodovia + km + corredor lateral) ou
 * de uma seleção explícita, já no formato do motor (`FuroPerfil`), e devolve
 * junto o detalhe de cada furo para o mini perfil do tooltip: 4 consultas em
 * lote para as filhas, nunca uma por furo. Erro de leitura nunca vira dado
 * faltando em silêncio: cada falha entra em `erros` (banner de erro na tela e
 * nota no desenho exportado), e a falha na leitura dos furos marca `falhaFuros`
 * (estado de erro, não "nenhum furo").
 */

export const LIMITE_FUROS_PERFIL = 200;
const LOTE_IN = 100; // ids por `in (...)`: mantém a URL do Data API curta
export type SelecaoFuros =
  | { rodovia: string; kmDe: number; kmAte: number; corredorM: number }
  | { ids: string[] };

export interface FurosDoPerfil {
  furos: FuroPerfil[];
  /** Por id do furo: o que o `PerfilIndividual` compacto precisa (sem anexos/lavagem). */
  detalhes: Record<string, SondagemDetalhe>;
  unidades: SondagemUnidadeRow[];
  rodovia: string | null;
  avisos: string[];
  /** Leituras que falharam: o perfil está incompleto (nível de erro). */
  erros: string[];
  /** A leitura dos furos falhou: não há perfil, nem "nenhum furo". */
  falhaFuros: boolean;
}

const COLUNAS =
  "id, projeto_id, codigo, tipo, status, executora, data_fim, rodovia, km, lado, prof_final_m, cota_boca_m, cota_origem, distancia_eixo_m, coord_origem";

type Linha = Record<string, unknown>;

const COTA_ESTIMADA = new Set(["mdt", "topografia_projeto"]);

/** No corredor: |distância| ≤ corredor; distância ausente só vale 0 quando o furo foi posicionado pelo km. */
function noCorredor(s: Linha, corredorM: number): boolean {
  const d = s.distancia_eixo_m as number | null | undefined;
  if (d === null || d === undefined) return s.coord_origem === "malha";
  return Math.abs(d) <= corredorM;
}

function lista(codigos: string[]): string {
  return codigos.length > 8 ? `${codigos.slice(0, 8).join(", ")} e mais ${codigos.length - 8}` : codigos.join(", ");
}

/** Rodovia com mais furos (empate: ordem alfabética). */
function rodoviaDominante(furos: Linha[]): string {
  const contagem = new Map<string, number>();
  for (const f of furos) contagem.set(f.rodovia as string, (contagem.get(f.rodovia as string) ?? 0) + 1);
  return [...contagem.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0];
}

type Cliente = Awaited<ReturnType<typeof createServerClient>>;

const lotes = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / LOTE_IN) }, (_, i) => ids.slice(i * LOTE_IN, (i + 1) * LOTE_IN));
const furosTxt = (n: number) => `${n} furo${n === 1 ? "" : "s"}`;

/** Coluna de profundidade de cada filha, para a ordem estável da paginação (`sondagem_id`, profundidade, `id`). */
const COLUNA_PROF: Record<string, string> = { sondagem_camada: "prof_de_m", sondagem_spt: "prof_m" };

/** Filhas por furo; `falhas` = quantos furos ficaram sem esta leitura (lote com erro em qualquer página = lote inteiro descartado). */
async function filhas(supabase: Cliente, tabela: string, ids: string[]): Promise<{ porFuro: Map<string, Linha[]>; falhas: number }> {
  const porFuro = new Map<string, Linha[]>();
  let falhas = 0;
  for (const lote of lotes(ids)) {
    const prof = COLUNA_PROF[tabela];
    const r = await lerPaginado<Linha>(
      () => supabase.from(tabela).select("*").in("sondagem_id", lote),
      prof ? ["sondagem_id", prof, "id"] : ["sondagem_id", "id"]
    );
    if (!r.ok) {
      logger.warn({ err: r.error }, `[sondagem.carregarFurosPerfil] ${tabela}`);
      falhas += lote.length;
      continue;
    }
    for (const l of r.rows) {
      const k = l.sondagem_id as string;
      porFuro.set(k, [...(porFuro.get(k) ?? []), numerificar(l)]);
    }
  }
  return { porFuro, falhas };
}

/** Leitura de NA que vale no perfil: a de 24 h prevalece sobre a inicial; "não encontrado" = sem nível. */
function naDoPerfil(leituras: Linha[]): number | null {
  const escolhida = leituras.find((r) => r.tipo === "24h") ?? leituras.find((r) => r.tipo === "inicial");
  if (!escolhida || escolhida.nao_encontrado === true) return null;
  return typeof escolhida.prof_na_m === "number" ? escolhida.prof_na_m : null;
}

/** Catálogo de unidades da concessão (mesmas colunas de `listUnidades`), mas com o erro propagado. `null` = falhou. */
async function lerUnidades(supabase: Cliente, projetoId: string): Promise<SondagemUnidadeRow[] | null> {
  const { data, error } = await supabase
    .from("sondagem_unidade")
    .select("id, codigo, nome, ordem, grupo, cor_hex, hachura")
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    .order("ordem", { ascending: true });
  if (error || !data) {
    logger.warn({ err: error }, "[sondagem.carregarFurosPerfil] sondagem_unidade");
    return null;
  }
  return data as SondagemUnidadeRow[];
}

/**
 * Furos da seleção, sempre escopados ao projeto. Ids: em lotes (URL curta).
 * Trecho: todas as páginas, porque o corredor filtra depois, em JS, e um
 * trecho denso passa do teto de linhas do Data API. `null` = a leitura falhou.
 */
async function lerSondagens(supabase: Cliente, projetoId: string, sel: SelecaoFuros): Promise<Linha[] | null> {
  const base = () => supabase.from("sondagem").select(COLUNAS).eq("projeto_id", projetoId);
  const linhas: Linha[] = [];
  const falhou = (error: unknown) => {
    logger.warn({ err: error }, "[sondagem.carregarFurosPerfil]");
    return null;
  };
  if ("ids" in sel) {
    for (const lote of lotes(sel.ids)) {
      const { data, error } = await base().in("id", lote);
      if (error || !data) return falhou(error);
      linhas.push(...(data as Linha[]));
    }
  } else {
    const r = await lerPaginado<Linha>(
      () => base().eq("rodovia", sel.rodovia).not("km", "is", null).gte("km", sel.kmDe).lte("km", sel.kmAte),
      ["km", "id"]
    );
    if (!r.ok) return falhou(r.error);
    linhas.push(...r.rows);
  }
  return linhas.map(numerificar);
}

const FALHA_FILHA: Record<string, string> = {
  sondagem_camada: "as camadas",
  sondagem_spt: "os ensaios SPT",
  sondagem_na: "as leituras de nível d'água",
  sondagem_manobra: "as manobras",
};

export async function carregarFurosPerfil(projetoId: string, sel: SelecaoFuros): Promise<FurosDoPerfil> {
  const avisos: string[] = [];
  const erros: string[] = [];
  const supabase = await createServerClient();
  const lidasUnidades = await lerUnidades(supabase, projetoId);
  const unidades = lidasUnidades ?? [];
  if (!lidasUnidades) {
    erros.push("Não foi possível carregar o catálogo de unidades geotécnicas: as camadas aparecem sem classificação.");
  }
  const vazio = (rodovia: string | null, falhaFuros = false): FurosDoPerfil => ({
    furos: [], detalhes: {}, unidades, rodovia, avisos, erros, falhaFuros,
  });
  if ("ids" in sel && sel.ids.length === 0) return vazio(null);
  if ("ids" in sel && sel.ids.length > LIMITE_FUROS_PERFIL) {
    avisos.push(
      `${sel.ids.length} furos selecionados; o perfil usa os ${LIMITE_FUROS_PERFIL} primeiros da seleção. Selecione menos furos.`
    );
    sel = { ids: sel.ids.slice(0, LIMITE_FUROS_PERFIL) };
  }

  const lidas = await lerSondagens(supabase, projetoId, sel);
  if (!lidas) {
    erros.push("Não foi possível carregar os furos do perfil. Recarregue a página; se persistir, contate o suporte.");
    return vazio("ids" in sel ? null : sel.rodovia, true);
  }
  // Sem km não há posição longitudinal: nunca entra, mesmo que o banco devolva.
  const semKm = lidas.filter((s) => typeof s.km !== "number" || !Number.isFinite(s.km));
  let candidatas = lidas.filter((s) => !semKm.includes(s));
  let rodovia: string | null = "ids" in sel ? null : sel.rodovia;

  if ("ids" in sel) {
    if (semKm.length) avisos.push(`Fora da malha (sem km), não entram no perfil: ${lista(semKm.map((s) => s.codigo as string))}.`);
    if (candidatas.length) {
      rodovia = rodoviaDominante(candidatas);
      const outras = candidatas.filter((s) => s.rodovia !== rodovia);
      if (outras.length) {
        avisos.push(
          `O perfil é de uma rodovia só (${rodovia}); ficaram de fora: ${lista(outras.map((s) => `${s.codigo} (${s.rodovia})`))}.`
        );
      }
      candidatas = candidatas.filter((s) => s.rodovia === rodovia);
    }
  } else {
    const { corredorM } = sel;
    // R18: sem distância ao eixo e posicionado por coordenada, não há como saber se está no corredor.
    const semDistancia = candidatas.filter((s) => (s.distancia_eixo_m === null || s.distancia_eixo_m === undefined) && s.coord_origem !== "malha");
    if (semDistancia.length) {
      avisos.push(
        `Sem distância ao eixo, não entram no corredor: ${lista(semDistancia.map((s) => s.codigo as string))}. Confira a coordenada desses furos.`
      );
    }
    candidatas = candidatas.filter((s) => noCorredor(s, corredorM));
  }

  candidatas.sort((a, b) => (a.km as number) - (b.km as number) || String(a.codigo).localeCompare(String(b.codigo)));
  if (candidatas.length > LIMITE_FUROS_PERFIL) {
    const ultimo = candidatas[LIMITE_FUROS_PERFIL - 1];
    avisos.push(
      `O trecho tem ${candidatas.length} furos; o perfil mostra os ${LIMITE_FUROS_PERFIL} primeiros (até ${ultimo.codigo}). Reduza o intervalo de km.`
    );
    candidatas = candidatas.slice(0, LIMITE_FUROS_PERFIL);
  }
  if (!candidatas.length) return vazio(rodovia);

  const ids = candidatas.map((s) => s.id as string);
  const tabelas = ["sondagem_camada", "sondagem_spt", "sondagem_na", "sondagem_manobra"] as const;
  const lidasFilhas = await Promise.all(tabelas.map((t) => filhas(supabase, t, ids)));
  tabelas.forEach((t, i) => {
    const n = lidasFilhas[i].falhas;
    if (n) erros.push(`Não foi possível carregar ${FALHA_FILHA[t]} de ${furosTxt(n)}: o perfil está incompleto.`);
  });
  const [camadas, spt, na, manobras] = lidasFilhas.map((l) => l.porFuro);
  const ordem = new Map(unidades.map((u) => [u.id, u.ordem]));

  const furos: FuroPerfil[] = [];
  const detalhes: Record<string, SondagemDetalhe> = {};
  for (const s of candidatas) {
    const id = s.id as string;
    const camadasDoFuro = (camadas.get(id) ?? []).sort((a, b) => (a.prof_de_m as number) - (b.prof_de_m as number));
    const naDoFuro = na.get(id) ?? [];
    furos.push({
      id,
      codigo: s.codigo as string,
      km: s.km as number,
      cotaBoca: typeof s.cota_boca_m === "number" ? s.cota_boca_m : null,
      cotaEstimada: COTA_ESTIMADA.has(s.cota_origem as string),
      profFinal: s.prof_final_m as number,
      naProf: naDoPerfil(naDoFuro),
      camadas: camadasDoFuro.map(
        (c): CamadaPerfil => {
          const unidadeId = (c.unidade_id as string | null) ?? null;
          return {
            id: c.id as string,
            unidadeId,
            ordem: unidadeId ? (ordem.get(unidadeId) ?? null) : null,
            profDe: c.prof_de_m as number,
            profAte: c.prof_ate_m as number,
            lente: c.lente === true,
          };
        }
      ),
    });
    detalhes[id] = {
      ...(s as unknown as SondagemDetalhe),
      longitude: null,
      latitude: null,
      dados: {},
      camadas: camadasDoFuro,
      spt: (spt.get(id) ?? []).sort((a, b) => (a.prof_m as number) - (b.prof_m as number)),
      lavagem: [],
      na: naDoFuro,
      manobras: manobras.get(id) ?? [],
      anexos: [],
    };
  }
  return { furos, detalhes, unidades, rodovia, avisos, erros, falhaFuros: false };
}
