/**
 * Domínio de Tarefa — máquina de status + invariantes (T-63 / FATIA Kanban).
 *
 * Puro (sem IO): importado por queries, actions e telas. As regras são a
 * fonte única — o SQL (migration 0024) só guarda CHECKs de formato, não
 * transições (decisão da spec T-63: invariantes na lib).
 *
 * Máquina de status (4 colunas do kanban):
 *
 *   aberta ──────► em_andamento ──────► concluida
 *     │                 │                  │
 *     ▼                 ▼                  ▼ (reabrir — limpa conclusão)
 *   cancelada ◄─────── cancelada        aberta
 *     │
 *     ▼ (reabrir)
 *   aberta
 *
 * Transições permitidas:
 *   aberta        → em_andamento | cancelada
 *   em_andamento  → concluida | cancelada | aberta (devolver ao backlog)
 *   concluida     → aberta (reabrir — data_conclusao é limpa)
 *   cancelada     → aberta (reabrir)
 *
 * invariantes de datas (validarDatas):
 *   - data_conclusao só pode existir com status concluida
 *   - ao entrar em concluida sem data_conclusao, a action carimba hoje
 *   - data_planejada é livre (passada = atraso visível, não erro)
 */

import type { StatusBadgeStatus } from "@/lib/domain/types";

export type TarefaStatus = "aberta" | "em_andamento" | "concluida" | "cancelada";

export type TarefaPrioridade = "baixa" | "media" | "alta" | "urgente";

export type TarefaOrigemTipo =
  | "nfe"
  | "lote"
  | "pilha"
  | "ensaio"
  | "amarracao"
  | "amostragem"
  | "aplicacao"
  | "manual"
  | "nc";

/** Transições válidas — chave = status atual, valor = destinos permitidos. */
const TRANSICOES: Record<TarefaStatus, readonly TarefaStatus[]> = {
  aberta: ["em_andamento", "cancelada"],
  em_andamento: ["concluida", "cancelada", "aberta"],
  concluida: ["aberta"],
  cancelada: ["aberta"],
};

export function podeTransicionar(
  de: TarefaStatus,
  para: TarefaStatus
): boolean {
  return TRANSICOES[de]?.includes(para) ?? false;
}

/**
 * Valida mudança de status conjuntamente com as datas.
 * Retorna mensagem de erro pt-BR ou null quando ok.
 */
export function validarTransicaoComDatas(args: {
  de: TarefaStatus;
  para: TarefaStatus;
  dataConclusaoAtual: string | null;
}): string | null {
  const { de, para, dataConclusaoAtual } = args;
  if (de === para) return null;
  if (!podeTransicionar(de, para)) {
    return `Transição inválida: ${TAREFA_STATUS_LABEL[de]} → ${TAREFA_STATUS_LABEL[para]}.`;
  }
  if (de === "concluida" && para === "aberta" && !dataConclusaoAtual) {
    // inconsistência de dado antigo — permitir reabrir mesmo assim
    return null;
  }
  return null;
}

/**
 * Efeito colateral de datas ao aplicar uma transição de status.
 * A action aplica este diff no UPDATE (fonte única do acoplamento
 * status × data_conclusao × concluida_por — rework 0043).
 */
export function efeitoDatasParaTransicao(
  para: TarefaStatus,
  hojeISO: string
): { data_conclusao: string | null } {
  if (para === "concluida") {
    // carimba hoje — a UI permite sobrescrever depois via form
    return { data_conclusao: hojeISO };
  }
  // sair de concluida (ou qualquer outro destino) limpa a conclusão
  return { data_conclusao: null };
}

/** Distância entre cards vizinhos ao criar/rebalancear uma coluna (T-172). */
export const POSICAO_PASSO = 65536;

/** Abaixo deste gap entre vizinhos a coluna precisa ser rebalanceada. */
export const POSICAO_GAP_MINIMO = 1e-6;

/**
 * Posição fracionária do card solto entre `anterior` e `seguinte` (null = sem
 * vizinho daquele lado). Topo usa `seguinte - passo`, não `seguinte / 2`,
 * porque o trigger da 0087 já gera posições negativas no topo.
 */
export function calcularPosicao(
  anterior: number | null,
  seguinte: number | null
): { posicao: number; rebalancear: boolean } {
  if (
    (anterior !== null && !Number.isFinite(anterior)) ||
    (seguinte !== null && !Number.isFinite(seguinte))
  ) {
    throw new RangeError("Posição de vizinho não finita.");
  }
  if (anterior === null) {
    const posicao = seguinte === null ? POSICAO_PASSO : seguinte - POSICAO_PASSO;
    return { posicao, rebalancear: false };
  }
  if (seguinte === null) {
    return { posicao: anterior + POSICAO_PASSO, rebalancear: false };
  }
  if (anterior >= seguinte) {
    throw new RangeError("Vizinho anterior deve vir antes do seguinte.");
  }
  return {
    posicao: (anterior + seguinte) / 2,
    rebalancear: seguinte - anterior < POSICAO_GAP_MINIMO,
  };
}

// ----------------------------------------------------------------------------
// Labels e mapeamentos de UI
// ----------------------------------------------------------------------------

export const TAREFA_STATUS_LABEL: Record<TarefaStatus, string> = {
  aberta: "Aberta",
  em_andamento: "Em andamento",
  concluida: "Concluída",
  cancelada: "Cancelada",
};

export const TAREFA_PRIORIDADE_LABEL: Record<TarefaPrioridade, string> = {
  baixa: "Baixa",
  media: "Média",
  alta: "Alta",
  urgente: "Urgente",
};

export const TAREFA_ORIGEM_LABEL: Record<TarefaOrigemTipo, string> = {
  nfe: "NF-e",
  lote: "Lote",
  pilha: "Pilha RAP",
  ensaio: "Ensaio",
  amarracao: "Ensaio faltante",
  amostragem: "Amostragem PCT",
  aplicacao: "Aplicação esquecida",
  manual: "Manual",
  nc: "Não conformidade",
};

/** Ordem das 4 colunas do kanban. */
export const KANBAN_COLUNAS: readonly TarefaStatus[] = [
  "aberta",
  "em_andamento",
  "concluida",
  "cancelada",
];

/**
 * Status terminais — as 2 colunas do kanban que acumulam para sempre.
 *
 * T-49: `aberta`/`em_andamento` são limitadas na prática pelo tamanho do time,
 * então o board traz TODAS (esconder tarefa acionável seria bug, não
 * otimização). Só as terminais ganham janela — é um corte com sentido de
 * negócio, não posicional; paginação normal fatiaria no meio das colunas.
 */
export const TAREFA_STATUS_TERMINAIS: readonly TarefaStatus[] = [
  "concluida",
  "cancelada",
];

/** Janela das colunas terminais do kanban (dias, sobre `atualizado_em`). */
export const TAREFA_JANELA_TERMINAIS_DIAS = 90;

/** Corte ISO para a janela das terminais. Recebe `hoje` para ser testável. */
export function cortesTerminaisIso(hoje: Date = new Date()): string {
  const corte = new Date(hoje);
  corte.setDate(corte.getDate() - TAREFA_JANELA_TERMINAIS_DIAS);
  return corte.toISOString();
}

/**
 * Filtro `.or()` do PostgREST para as 2 listagens do kanban: TODAS as
 * acionáveis (qualquer idade) + as terminais dentro da janela.
 *
 * Puro de propósito — o formato do filtro é a parte fácil de errar em
 * silêncio (um `or` malformado não explode: o PostgREST devolve 400, mas um
 * `or` *válido* e semanticamente errado passaria despercebido).
 */
export function filtroJanelaKanban(hoje: Date = new Date()): string {
  const terminais = TAREFA_STATUS_TERMINAIS.join(",");
  const acionaveis = KANBAN_COLUNAS.filter(
    (s) => !TAREFA_STATUS_TERMINAIS.includes(s)
  ).join(",");
  return `status.in.(${acionaveis}),and(status.in.(${terminais}),atualizado_em.gte.${cortesTerminaisIso(hoje)})`;
}

/** StatusBadge reuse: 3 dos 4 status têm badge nativo; cancelada é neutra. */
export const TAREFA_STATUS_TO_BADGE: Record<
  TarefaStatus,
  StatusBadgeStatus | null
> = {
  aberta: "pendente",
  em_andamento: "em-execucao",
  concluida: "concluida",
  cancelada: null, // sem badge nativo "Cancelada" — chip neutro na UI
};

/** Badge mostrado como prioridade do card (dot colorido + label). */
export const PRIORIDADE_TONE: Record<
  TarefaPrioridade,
  "success" | "attention" | "danger" | "neutral"
> = {
  baixa: "neutral",
  media: "success",
  alta: "attention",
  urgente: "danger",
};

// ----------------------------------------------------------------------------
// Typeguards (query params / formData)
// ----------------------------------------------------------------------------

export function isTarefaStatus(v: string): v is TarefaStatus {
  return (
    v === "aberta" ||
    v === "em_andamento" ||
    v === "concluida" ||
    v === "cancelada"
  );
}

export function isTarefaPrioridade(v: string): v is TarefaPrioridade {
  return (
    v === "baixa" || v === "media" || v === "alta" || v === "urgente"
  );
}

export function isTarefaOrigemTipo(v: string): v is TarefaOrigemTipo {
  return (
    v === "nfe" ||
    v === "lote" ||
    v === "pilha" ||
    v === "ensaio" ||
    v === "amarracao" ||
    v === "amostragem" ||
    v === "aplicacao" ||
    v === "manual" ||
    v === "nc"
  );
}
