import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { GMM_MANUAL } from "./gmm_ref";
import type { FichaDetalheRow, FichaInsertPayload } from "./schema";
import type { FichaStatus } from "./status";

/**
 * Ensaio repetido por causa de uma não conformidade (0241): a ficha nova nasce com o cabeçalho da antiga e sem nenhuma
 * medida, e guarda a NC que pediu a repetição. As travas moram no banco; aqui ficam a cópia e as perguntas da tela.
 */
export interface FichaLigada {
  id: string;
  codigo: string | null;
  status: FichaStatus;
}
export type RepeticaoNc = FichaLigada;

/** Repetição com resultado: a NC pode encerrar. Mesma lista de `tarefa_nc_antes_update` (0241). */
const LIBERA_NC: readonly FichaStatus[] = ["validado", "reprovado", "descartado"];

/** Primeira repetição ainda sem resultado (segura o encerramento da NC), ou nada. */
export function repeticaoEmAberto(reps: readonly RepeticaoNc[]): RepeticaoNc | null {
  return reps.find((r) => !LIBERA_NC.includes(r.status)) ?? null;
}

/** Repetição que ocupa a vaga da NC: só a descartada permite abrir outra. */
export function repeticaoViva(reps: readonly RepeticaoNc[]): RepeticaoNc | null {
  return reps.find((r) => r.status !== "descartado") ?? null;
}

export function fraseEncerrarComRepeticao(r: RepeticaoNc): string {
  return `O ensaio repetido (${r.codigo ?? "ficha nova"}) ainda não tem resultado. Valide ou reprove essa ficha antes de encerrar a NC.`;
}

/** Preenchidos por quem refaz o ensaio: quem executou, qual amostra e qual equipamento. */
const DE_QUEM_REFAZ = ["executor", "amostra_identificacao", "equipamento_id", "gmm_ref_motivo", "gmm_ref_origem_id"];
/** Números que vêm do projeto. Os outros são medida ou calibração e ficam em branco. */
const NUMERO_DE_PROJETO = /projeto|_ref$|^abatimento_(min|max)_/;

/** Campos do cabeçalho que a ficha nova herda: texto e escolha, mais os números de projeto. Nunca data nem medida. */
export function atributosParaRepetir(
  feCode: string,
  variante: string | null,
  atributos: Record<string, unknown>
): Record<string, unknown> {
  if (!FICHA_CATALOG[feCode]) return {};
  const campos = getSpec(feCode, variante ?? undefined)?.atributos ?? [];
  return Object.fromEntries(
    campos
      .filter((c) => atributos[c.name] !== undefined && !DE_QUEM_REFAZ.includes(c.name))
      // Densidade máxima digitada à mão é medida: a repetição volta a procurar o ensaio.
      .filter((c) => !(c.name === "gmm_ref_id" && atributos[c.name] === GMM_MANUAL))
      .filter((c) => c.tipo === "text" || c.tipo === "select" || (c.tipo === "number" && NUMERO_DE_PROJETO.test(c.name)))
      .map((c) => [c.name, atributos[c.name]])
  );
}

export function montarRepeticao(
  origem: FichaDetalheRow,
  ctx: { ncId: string; obraId: string; hoje: string }
): FichaInsertPayload {
  return {
    tenant_id: "", // posto por `createFicha`
    obra_id: ctx.obraId,
    fe_code: origem.fe_code,
    familia: origem.familia,
    variante: origem.variante,
    unidade: origem.unidade,
    obra: origem.obra,
    rodovia: origem.rodovia,
    pista: origem.pista,
    registro_num: null,
    estaca_km: origem.estaca_km,
    faixa: origem.faixa,
    posicao: origem.posicao,
    hora_ensaio: null,
    contrato: origem.contrato,
    data_coleta: ctx.hoje,
    data_ensaio: ctx.hoje,
    atributos: atributosParaRepetir(origem.fe_code, origem.variante, origem.atributos ?? {}),
    resultado_bruto: {},
    etapa_obra_id: origem.etapa_obra_id ?? null,
    comentario_etapa: null,
    ensaio_id: null,
    projeto_dosagem_id: origem.projeto_dosagem_id,
    lote_usinagem_id: origem.lote_usinagem_id,
    nfe_id: origem.nfe_id,
    criado_por: null,
    repete_nc_id: ctx.ncId,
  };
}
