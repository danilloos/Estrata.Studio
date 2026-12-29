import "server-only";
import { createHash } from "node:crypto";
import { logger } from "@/lib/logger";
import { lerPaginado } from "@/lib/db/paginar";
import { createServerClient } from "@/lib/supabase-server";
import { chaveKm, lerPlanilhaSondagens, type FuroImport, type ProblemaImport } from "@/lib/domain/sondagem/planilha";
import { UNIDADES_PADRAO } from "@/lib/domain/sondagem/unidades";
import {
  createSondagem,
  garantirUnidadesPadrao,
  kmTemMalha,
  listUnidades,
  salvarCamadas,
  salvarDcp,
  salvarManobras,
  salvarNa,
  salvarSpt,
  updateSondagem,
  type ResultadoFilhas,
} from "./queries";
import { ErroPlanilhaSondagens, lerArquivoSondagens } from "./planilha_xlsx";
import { gravarLabDoFuro } from "./laboratorio";

/**
 * Importação de sondagens por planilha (T-193 Task 9) — SPECS §Sondagens §7.
 *
 * Duas fases, sem estado no servidor (mesmo desenho da reimportação da malha):
 *   1. `analisarArquivo`: lê o xlsx, valida e devolve o relatório + um hash do que seria
 *      gravado. Não escreve nada.
 *   2. `gravarArquivo`: o cliente reenvia o MESMO arquivo com o hash. O arquivo é lido e
 *      validado de novo aqui (nunca se confia em payload devolvido pelo cliente); se o hash
 *      do plano não bate, o arquivo ou o acervo mudou desde a análise e nada é gravado.
 *
 * Toda escrita passa pelas queries existentes (autorização, posição e cota incluídas).
 */

const CONCORRENCIA = 3;
const AVISO_RASCUNHO = /voltou a rascunho/i;

interface Existente {
  id: string;
  codigo: string;
  status: string;
  tipo: string;
}

/**
 * `salvarCamadas` só devolve texto (sem código de erro): a recusa por camada com ensaios
 * ligados é reconhecida pelo começo estável da mensagem de `reconciliarCamadas`
 * ("A camada X–Y m tem N ensaio(s) ligado(s)."). Reimportar o mesmo arquivo seria recusado de novo.
 */
const RECUSA_ENSAIOS_LIGADOS = /^A camada .+ tem \d+ ensaios? ligados?\./;
const SUFIXO_ENSAIOS_LIGADOS = "Mova ou exclua os ensaios ligados, ou mantenha os intervalos dessas camadas na planilha.";
function ehRecusaPorEnsaios(erro?: string): boolean {
  return erro !== undefined && RECUSA_ENSAIOS_LIGADOS.test(erro);
}

/**
 * Furos já cadastrados na concessão (RLS), TODAS as páginas (lib/db/paginar.ts). Erro propaga:
 * planejar tudo como "criar" por causa de uma leitura que falhou duplicaria ou sobrescreveria
 * furos às cegas.
 */
export async function lerExistentes(projetoId: string): Promise<Existente[]> {
  const supabase = await createServerClient();
  const r = await lerPaginado<Existente>(
    () => supabase.from("sondagem").select("id, codigo, status, tipo").eq("projeto_id", projetoId),
    ["codigo", "id"]
  );
  if (!r.ok) {
    logger.warn({ err: r.error, projetoId }, "[sondagem.importar] lerExistentes");
    throw new Error("lerExistentes");
  }
  return r.rows;
}
/** Teto de linhas do relatório devolvidas ao cliente (o resto vem só como contagem). */
export const MAX_PROBLEMAS_NA_RESPOSTA = 3000;

export interface ResumoAnalise {
  furosNoArquivo: number;
  aCriar: number;
  aAtualizar: number;
  excluidos: number;
  erros: number;
  avisos: number;
}

export type Acao = "criar" | "atualizar";
interface ItemPlano {
  furo: FuroImport;
  acao: Acao;
  id?: string;
}

export type Analise =
  | { ok: false; error: string }
  | {
      ok: true;
      resumo: ResumoAnalise;
      problemas: ProblemaImport[];
      problemasOmitidos: number;
      /** Linhas de camadas/ensaios cujo furo não está na LOCA (alerta no topo do relatório). */
      linhasSemFuro: number;
      /** Furos a atualizar que hoje estão `conferida` (voltam a rascunho ao gravar). */
      conferidosAAtualizar: string[];
      hash: string;
      plano: ItemPlano[];
    };

export async function analisarArquivo(projetoId: string, bytes: Buffer, nome: string): Promise<Analise> {
  let linhas;
  try {
    linhas = await lerArquivoSondagens(bytes, nome);
  } catch (e) {
    if (e instanceof ErroPlanilhaSondagens) return { ok: false, error: e.message };
    logger.warn({ err: e }, "[sondagem.importar] leitura do xlsx");
    return { ok: false, error: "Não foi possível ler a planilha." };
  }

  let existentes: Existente[];
  try {
    existentes = await lerExistentes(projetoId);
  } catch {
    return { ok: false, error: "Não foi possível consultar os furos já cadastrados da concessão. Nada foi analisado; tente de novo." };
  }
  const unidades = await listUnidades(projetoId);
  // Concessão ainda sem catálogo: ele nasce no primeiro cadastro com o padrão.
  const codigosUnidade = (unidades.length ? unidades : UNIDADES_PADRAO).map((u) => u.codigo);
  let leitura = lerPlanilhaSondagens(linhas, { unidades: codigosUnidade });
  // Furo por km sem malha no km: o salvar o recusaria (resolverPosicao). A leitura é pura, então o dado entra por parâmetro.
  const kmsSemMalha = await kmsSemMalhaDe(projetoId, leitura.furos);
  if (kmsSemMalha.size) leitura = lerPlanilhaSondagens(linhas, { unidades: codigosUnidade, kmsSemMalha });
  const porCodigo = new Map(existentes.map((s) => [s.codigo, s]));

  const plano: ItemPlano[] = leitura.furos.map((furo) => {
    const id = porCodigo.get(furo.codigo)?.id;
    return id ? { furo, acao: "atualizar" as const, id } : { furo, acao: "criar" as const };
  });
  const erros = leitura.problemas.filter((p) => p.nivel === "erro").length;
  return {
    ok: true,
    resumo: {
      furosNoArquivo: leitura.furosNoArquivo,
      aCriar: plano.filter((p) => p.acao === "criar").length,
      aAtualizar: plano.filter((p) => p.acao === "atualizar").length,
      excluidos: leitura.furosNoArquivo - leitura.furos.length,
      erros,
      avisos: leitura.problemas.length - erros,
    },
    problemas: leitura.problemas.slice(0, MAX_PROBLEMAS_NA_RESPOSTA),
    problemasOmitidos: Math.max(0, leitura.problemas.length - MAX_PROBLEMAS_NA_RESPOSTA),
    linhasSemFuro: leitura.linhasSemFuro,
    conferidosAAtualizar: plano
      .filter((p) => p.acao === "atualizar" && porCodigo.get(p.furo.codigo)?.status === "conferida")
      .map((p) => p.furo.codigo),
    hash: hashDoPlano(plano),
    plano,
  };
}

/** Pares rodovia+km (uma consulta por par distinto, `CONCORRENCIA` ao mesmo tempo) dos furos por km que não têm malha. */
async function kmsSemMalhaDe(projetoId: string, furos: FuroImport[]): Promise<Set<string>> {
  const pares = new Map<string, { rodovia: string; km: number }>();
  for (const { loca } of furos) {
    const p = loca.posicao;
    if (p.modo === "km") pares.set(chaveKm(p.rodovia, p.km), { rodovia: p.rodovia, km: p.km });
  }
  const fila = [...pares];
  const semMalha = new Set<string>();
  const operario = async () => {
    for (let item = fila.shift(); item; item = fila.shift()) {
      if (!(await kmTemMalha(projetoId, item[1].rodovia, item[1].km))) semMalha.add(item[0]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, fila.length) }, operario));
  return semMalha;
}

function hashDoPlano(plano: ItemPlano[]): string {
  return createHash("sha256")
    .update(JSON.stringify(plano.map((p) => [p.acao, p.id ?? null, p.furo])))
    .digest("hex");
}

export interface ResultadoFuro {
  codigo: string;
  /** `sem_alteracoes`: furo existente idêntico ao arquivo — nada gravado, conferido continua conferido (R23). */
  resultado: "criado" | "atualizado" | "sem_alteracoes" | "falhou";
  mensagem?: string;
  avisos: string[];
  /** O furo estava conferido e voltou a rascunho. */
  voltouRascunho: boolean;
  /** Avisos de posição (os que não são o de rascunho). */
  avisosPosicao: string[];
}

export type Gravacao =
  | { ok: false; error: string }
  | {
      ok: true;
      criados: number;
      atualizados: number;
      semAlteracoes: number;
      falhas: number;
      /** Furos recusados na análise (erro de validação) e que ficaram de fora. */
      excluidos: number;
      resultados: ResultadoFuro[];
    };

/**
 * `obraId` = obra de lançamento dos ensaios da aba LAB (a ativa do usuário). O ensaio é da
 * concessão inteira (RLS por projeto); a obra só registra quem lançou (T-195, §11).
 */
export async function gravarArquivo(
  projetoId: string,
  bytes: Buffer,
  nome: string,
  hashEsperado: string,
  obraId: string
): Promise<Gravacao> {
  const analise = await analisarArquivo(projetoId, bytes, nome);
  if (!analise.ok) return analise;
  if (analise.hash !== hashEsperado) {
    return { ok: false, error: "O arquivo ou o acervo mudou desde a análise. Analise o arquivo de novo antes de gravar." };
  }
  if (analise.plano.length === 0) return { ok: false, error: "Nenhum furo válido para gravar." };

  // Catálogo ainda vazio: semeia o padrão uma vez, antes da fila (as camadas precisam dos ids).
  let unidades = await listUnidades(projetoId);
  if (unidades.length === 0 && analise.plano.some((p) => p.furo.unidadeCodigos.some(Boolean))) {
    await garantirUnidadesPadrao(projetoId);
    unidades = await listUnidades(projetoId);
  }
  const idDaUnidade = new Map(unidades.map((u) => [u.codigo, u.id]));

  const resultados: ResultadoFuro[] = new Array(analise.plano.length);
  let proximo = 0;
  const operario = async () => {
    while (proximo < analise.plano.length) {
      const i = proximo++;
      resultados[i] = await gravarFuro(projetoId, analise.plano[i], idDaUnidade, obraId);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, analise.plano.length) }, operario));

  return {
    ok: true,
    criados: resultados.filter((r) => r.resultado === "criado").length,
    atualizados: resultados.filter((r) => r.resultado === "atualizado").length,
    semAlteracoes: resultados.filter((r) => r.resultado === "sem_alteracoes").length,
    falhas: resultados.filter((r) => r.resultado === "falhou").length,
    excluidos: analise.resumo.excluidos,
    resultados,
  };
}

async function gravarFuro(
  projetoId: string,
  item: ItemPlano,
  idDaUnidade: Map<string, string>,
  obraId: string
): Promise<ResultadoFuro> {
  const r = await gravarFuroBruto(projetoId, item, idDaUnidade, obraId);
  return {
    ...r,
    voltouRascunho: r.avisos.some((a) => AVISO_RASCUNHO.test(a)),
    avisosPosicao: [...new Set(r.avisos.filter((a) => !AVISO_RASCUNHO.test(a)))],
  };
}

async function gravarFuroBruto(
  projetoId: string,
  item: ItemPlano,
  idDaUnidade: Map<string, string>,
  obraId: string
): Promise<Omit<ResultadoFuro, "voltouRascunho" | "avisosPosicao">> {
  const { furo } = item;
  const avisos: string[] = [];
  // Só "atualizado" se algo foi de fato gravado (R23); quem não informa `alterado` conta como gravado.
  let mudou = item.acao === "criar";
  try {
    let id = item.id;
    if (item.acao === "atualizar") {
      const r = await updateSondagem(id!, furo.loca);
      avisos.push(...r.avisos);
      if (r.alterado !== false) mudou = true;
      if (!r.ok) return { codigo: furo.codigo, resultado: "falhou", mensagem: r.error ?? "Falha ao atualizar o furo.", avisos };
    } else {
      const r = await createSondagem(projetoId, furo.loca);
      avisos.push(...r.avisos);
      if (!r.id) return { codigo: furo.codigo, resultado: "falhou", mensagem: r.error ?? "Falha ao criar o furo.", avisos };
      id = r.id;
    }

    // Só substitui a lista que a planilha traz para o furo; as demais ficam como estão.
    const camadas = furo.camadas.map((c, i) => {
      const un = furo.unidadeCodigos[i];
      return un && idDaUnidade.has(un) ? { ...c, unidade_id: idDaUnidade.get(un) } : c;
    });
    const etapas: [string, number, () => Promise<ResultadoFilhas>][] = [
      ["camadas", camadas.length, () => salvarCamadas(id!, camadas, furo.manterCamada)],
      ["SPT", furo.spt.length, () => salvarSpt(id!, furo.spt)],
      ["nível d'água", furo.na.length, () => salvarNa(id!, furo.na)],
      ["manobras", furo.manobras.length, () => salvarManobras(id!, furo.manobras)],
      ["DCP", furo.dcp.length, () => salvarDcp(id!, furo.dcp)],
      // Depois das camadas: o ensaio aponta para o id da camada da amostra.
      ["laboratório", furo.lab.length, async () => {
        const r = await gravarLabDoFuro(id!, obraId, furo.lab);
        return r.ok ? { ok: true, alterado: r.criados > 0 } : { ok: false, error: r.error };
      }],
    ];
    for (const [rotulo, quantas, salvar] of etapas) {
      if (quantas === 0) continue;
      const r = await salvar();
      avisos.push(...(r.avisos ?? []));
      if (r.ok && r.alterado !== false) mudou = true;
      if (!r.ok) {
        const base = item.acao === "criar" ? "O furo foi criado, mas" : "Os dados do furo foram atualizados, mas";
        return {
          codigo: furo.codigo,
          resultado: "falhou",
          mensagem: `${base} falhou ao gravar ${rotulo}: ${(r.error ?? "erro desconhecido").replace(/\.$/, "")}. ${
            ehRecusaPorEnsaios(r.error) ? SUFIXO_ENSAIOS_LIGADOS : "Reimporte o arquivo para completar."
          }`,
          avisos,
        };
      }
    }
    const resultado = item.acao === "criar" ? "criado" : mudou ? "atualizado" : "sem_alteracoes";
    return { codigo: furo.codigo, resultado, avisos };
  } catch (e) {
    logger.error({ err: e, codigo: furo.codigo }, "[sondagem.importar] gravarFuro");
    return { codigo: furo.codigo, resultado: "falhou", mensagem: "Falha inesperada ao gravar o furo. Tente de novo.", avisos };
  }
}
