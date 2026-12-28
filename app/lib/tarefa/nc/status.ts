/**
 * Etapas, origens e disposições da NC (T-218 f1, SPECS §T-218-WeKan §3).
 *
 * Fonte única das listas: o CHECK da migration 0115 tem teste de paridade com
 * estas constantes. Puro (sem `server-only`): a UI e as actions usam a mesma
 * validação de movimento; o banco repete as travas em trigger.
 */
import type { TarefaStatus } from "@/lib/domain/tarefa";

export const ETAPAS_NC = [
  "aberta",
  "disposicao",
  "analise_causa",
  "acao_corretiva",
  "verificacao_eficacia",
  "encerrada",
  "cancelada",
] as const;
export type EtapaNc = (typeof ETAPAS_NC)[number];

/** As 6 colunas sempre visíveis do quadro (D27); cancelada fica oculta. */
export const ETAPAS_NC_ATIVAS: readonly EtapaNc[] = ETAPAS_NC.filter((e) => e !== "cancelada");

export const ETAPA_NC_LABEL: Record<EtapaNc, string> = {
  aberta: "Aberta",
  disposicao: "Disposição",
  analise_causa: "Análise de causa",
  acao_corretiva: "Ação corretiva",
  verificacao_eficacia: "Verificação de eficácia",
  encerrada: "Encerrada",
  cancelada: "Cancelada",
};

/** `tarefa.status` derivado da etapa (trigger no banco faz o mesmo). */
export const ETAPA_NC_STATUS: Record<EtapaNc, TarefaStatus> = {
  aberta: "aberta",
  disposicao: "em_andamento",
  analise_causa: "em_andamento",
  acao_corretiva: "em_andamento",
  verificacao_eficacia: "em_andamento",
  encerrada: "concluida",
  cancelada: "cancelada",
};

export const ORIGENS_NC = [
  "ficha_reprovada",
  "inspecao_campo",
  "auditoria",
  "reclamacao",
  "fiscalizacao",
  "ensaio",
  "usina",
  // T-250 6b (DECISÃO-91): recusa na pista e localização da descarga.
  "descarga",
  "outra",
] as const;
export type OrigemNc = (typeof ORIGENS_NC)[number];

export const ORIGEM_NC_LABEL: Record<OrigemNc, string> = {
  ficha_reprovada: "Ficha de ensaio",
  inspecao_campo: "Inspeção de campo",
  auditoria: "Auditoria",
  reclamacao: "Reclamação",
  fiscalizacao: "Fiscalização (ANTT/verificador)",
  ensaio: "Ensaio / controle tecnológico",
  usina: "Usina",
  descarga: "Descarga",
  outra: "Outra",
};

/** Origens automáticas (ficha reprovada; usina — T-250, DECISÃO-80; descarga — T-250 6b, DECISÃO-91). */
const ORIGENS_NC_AUTOMATICAS: readonly OrigemNc[] = ["ficha_reprovada", "usina", "descarga"];

/** Origens oferecidas no formulário manual. */
export const ORIGENS_NC_MANUAIS: readonly OrigemNc[] = ORIGENS_NC.filter((o) => !ORIGENS_NC_AUTOMATICAS.includes(o));

/** Parâmetros da média do lote que podem abrir NC (T-227 S4.4, DECISÃO-65). */
export const PARAMETROS_NC_MEDIA_LOTE = ["teor", "espessura"] as const;
export type ParametroNcMediaLote = (typeof PARAMETROS_NC_MEDIA_LOTE)[number];

export const PARAMETRO_NC_MEDIA_LOTE_LABEL: Record<ParametroNcMediaLote, string> = {
  teor: "teor de ligante",
  espessura: "espessura",
};

/** `tarefa_nc.referencia` da NC da média: chave de idempotência por lote + parâmetro. */
export function referenciaNcMediaLote(ticket: string, parametro: ParametroNcMediaLote): string {
  return `Lote ${ticket} — média de ${PARAMETRO_NC_MEDIA_LOTE_LABEL[parametro]}`;
}

/** Título da NC da média: nasce junto com a tarefa, então também acha duplicata se a gravação da referência falhar. */
export function tituloNcMediaLote(ticket: string, parametro: ParametroNcMediaLote): string {
  return `NC — lote ${ticket}: média de ${PARAMETRO_NC_MEDIA_LOTE_LABEL[parametro]} fora do critério`;
}

export function isParametroNcMediaLote(v: unknown): v is ParametroNcMediaLote {
  return typeof v === "string" && (PARAMETROS_NC_MEDIA_LOTE as readonly string[]).includes(v);
}

export const DISPOSICOES_NC = ["usar_como_esta", "retrabalhar", "remover_rejeitar"] as const;
export type DisposicaoNc = (typeof DISPOSICOES_NC)[number];

export const DISPOSICAO_NC_LABEL: Record<DisposicaoNc, string> = {
  usar_como_esta: "Usar como está",
  retrabalhar: "Retrabalhar",
  remover_rejeitar: "Remover / rejeitar",
};

export function isEtapaNc(v: unknown): v is EtapaNc {
  return typeof v === "string" && (ETAPAS_NC as readonly string[]).includes(v);
}

const SEQUENCIA: readonly EtapaNc[] = ETAPAS_NC_ATIVAS;

/**
 * D11 + P11: avança 1 por vez, volta para qualquer etapa anterior, cancela de
 * qualquer etapa não final. Encerrada e cancelada são terminais.
 */
export function transicaoNcPermitida(de: EtapaNc, para: EtapaNc): boolean {
  if (de === para || de === "encerrada" || de === "cancelada") return false;
  if (para === "cancelada") return true;
  const i = SEQUENCIA.indexOf(de);
  const j = SEQUENCIA.indexOf(para);
  return j === i + 1 || j < i;
}

/**
 * Categorias do pedido de cancelamento (0230, decisão do dono): lista fechada. O CHECK `nc_pedido_categoria_check` e a função
 * `nc_categoria_rotulo` da migration têm teste de paridade com estas constantes.
 */
export const CATEGORIAS_CANCELAMENTO_NC = ["erro_digitacao", "duplicada", "ensaio_invalido", "limite_errado"] as const;
export type CategoriaCancelamentoNc = (typeof CATEGORIAS_CANCELAMENTO_NC)[number];

export const CATEGORIA_CANCELAMENTO_NC_LABEL: Record<CategoriaCancelamentoNc, string> = {
  erro_digitacao: "Erro de digitação",
  duplicada: "Duplicada",
  ensaio_invalido: "Ensaio inválido",
  limite_errado: "Limite errado",
};

export function isCategoriaCancelamentoNc(v: unknown): v is CategoriaCancelamentoNc {
  return typeof v === "string" && (CATEGORIAS_CANCELAMENTO_NC as readonly string[]).includes(v);
}

export interface PedidoCancelamentoEntrada {
  categoria: string;
  motivo: string;
  evidencia: string;
  /** Id da NC que esta duplica (só categoria "duplicada"); vazio nas outras. */
  duplicadaId: string;
}

export type ResultadoPedidoCancelamentoNc =
  | { ok: true }
  | { ok: false; campo: keyof PedidoCancelamentoEntrada; error: string };

/** Teto de caracteres do motivo e da evidência do pedido: o mesmo dos CHECK `nc_pedido_motivo_check`/`nc_pedido_evidencia_check` (0230). */
export const LIMITE_TEXTO_PEDIDO_NC = 2000;
export const FRASE_LIMITE_PEDIDO_NC = `Use no máximo ${LIMITE_TEXTO_PEDIDO_NC} caracteres.`;

/** Mesmas regras que `nc_cancelamento_pedir` aplica no banco (mensagem boa antes da viagem; o banco repete a trava). */
export function validarPedidoCancelamentoNc(e: PedidoCancelamentoEntrada): ResultadoPedidoCancelamentoNc {
  if (!isCategoriaCancelamentoNc(e.categoria)) {
    return { ok: false, campo: "categoria", error: "Escolha a categoria do cancelamento." };
  }
  if (!preenchido(e.motivo)) return { ok: false, campo: "motivo", error: "Informe o motivo do cancelamento." };
  if (e.motivo.length > LIMITE_TEXTO_PEDIDO_NC) return { ok: false, campo: "motivo", error: FRASE_LIMITE_PEDIDO_NC };
  if (!preenchido(e.evidencia)) {
    return { ok: false, campo: "evidencia", error: "Informe a evidência: onde está a prova do que o motivo diz." };
  }
  if (e.evidencia.length > LIMITE_TEXTO_PEDIDO_NC) return { ok: false, campo: "evidencia", error: FRASE_LIMITE_PEDIDO_NC };
  if (e.categoria === "duplicada" && !preenchido(e.duplicadaId)) {
    return { ok: false, campo: "duplicadaId", error: "Diga qual NC esta duplica." };
  }
  if (e.categoria !== "duplicada" && preenchido(e.duplicadaId)) {
    return { ok: false, campo: "duplicadaId", error: "Só a categoria “Duplicada” indica outra NC." };
  }
  return { ok: true };
}

/** Campos da NC que as travas de saída olham (`tarefa_nc`). */
export interface DadosNc {
  disposicao: DisposicaoNc | null;
  disposicao_justificativa: string | null;
  causa_raiz: string | null;
  acao_corretiva: string | null;
  evidencia_eficacia: string | null;
  motivo_cancelamento: string | null;
  /** 0230: motivo escrito para voltar a NC de etapa (só aí é exigido). */
  motivo_retorno?: string | null;
  migrada: boolean;
}

export type ResultadoMovimentoNc =
  | { ok: true }
  | { ok: false; campo: keyof DadosNc | "etapa"; error: string };

const preenchido = (v: string | null | undefined): boolean => Boolean(v && v.trim().length > 0);

/**
 * Valida o movimento e os campos exigidos para sair de `de` rumo a `para`.
 * Avançar exige o campo da etapa; voltar exige o motivo escrito (0230); cancelar não é movimento:
 * é pedido que outra pessoa confere (0230).
 */
export function validarMovimentoNc(de: EtapaNc, para: EtapaNc, d: DadosNc): ResultadoMovimentoNc {
  if (!transicaoNcPermitida(de, para)) {
    return { ok: false, campo: "etapa", error: "Movimento de etapa não permitido para esta NC." };
  }
  if (para === "cancelada") {
    return {
      ok: false,
      campo: "etapa",
      error: "A NC não é cancelada por movimento: faça o pedido de cancelamento e outra pessoa o confirma.",
    };
  }
  const avanca = SEQUENCIA.indexOf(para) > SEQUENCIA.indexOf(de);
  if (!avanca) {
    return preenchido(d.motivo_retorno)
      ? { ok: true }
      : { ok: false, campo: "motivo_retorno", error: "Informe o motivo para voltar a NC de etapa." };
  }

  if (de === "disposicao") {
    if (!d.disposicao) return { ok: false, campo: "disposicao", error: "Registre a disposição antes de avançar." };
    if (d.disposicao === "usar_como_esta" && !preenchido(d.disposicao_justificativa)) {
      return { ok: false, campo: "disposicao_justificativa", error: "“Usar como está” exige justificativa técnica." };
    }
  }
  if (de === "analise_causa" && !preenchido(d.causa_raiz)) {
    return { ok: false, campo: "causa_raiz", error: "Registre a causa raiz antes de avançar." };
  }
  if (de === "acao_corretiva" && !preenchido(d.acao_corretiva)) {
    return { ok: false, campo: "acao_corretiva", error: "Registre a ação corretiva antes de avançar." };
  }
  if (para === "encerrada" && !d.migrada && !preenchido(d.evidencia_eficacia)) {
    return { ok: false, campo: "evidencia_eficacia", error: "Registre a evidência de eficácia para encerrar." };
  }
  return { ok: true };
}

/** A NC nasceu de uma ficha de ensaio (`criarNcAutomatica` grava o link dela): só essa oferece "Repetir ensaio". */
export function ncVeioDeFicha(nc: { origem_href?: string | null }): boolean {
  return nc.origem_href?.startsWith("/fichas/") ?? false;
}
