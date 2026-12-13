import type { TarefaMinhaRow } from "@/lib/tarefa/schema";
import { isTarefaStatus, type TarefaStatus } from "@/lib/domain/tarefa";

/**
 * Lógica pura do kanban (T-63 / T-172) — separada do componente p/ teste
 * unitário (drag-and-drop real em jsdom é flaky: getBoundingClientRect zerado
 * quebra a detecção de colisão do dnd-kit; o handler de decisão fica aqui).
 */

export interface MovimentoPlanejado {
  tarefaId: string;
  de: TarefaStatus;
  para: TarefaStatus;
  anteriorId: string | null;
  seguinteId: string | null;
}

type CardOrdenavel = Pick<TarefaMinhaRow, "id" | "status" | "posicao"> & {
  criado_em?: string;
  obra_id?: string;
};

// Mesma chave (posicao, criado_em, id) do rebalanceio da 0087 e das queries.
function ordenarPorPosicao<T extends CardOrdenavel>(rows: T[]): T[] {
  return [...rows].sort(
    (a, b) =>
      a.posicao - b.posicao ||
      (a.criado_em ?? "").localeCompare(b.criado_em ?? "") ||
      a.id.localeCompare(b.id)
  );
}

/**
 * Decide o movimento a partir de um drag-end: activeId = id do card,
 * overId = id de coluna (status) ou de card. Devolve os vizinhos do card na
 * coluna destino; null quando nada muda ou os ids são desconhecidos.
 */
export function planejarMovimento(
  rows: CardOrdenavel[],
  activeId: unknown,
  overId: unknown
): MovimentoPlanejado | null {
  if (typeof activeId !== "string" || typeof overId !== "string") return null;
  if (activeId === overId) return null;
  const card = rows.find((r) => r.id === activeId);
  if (!card) return null;
  const de = card.status as TarefaStatus;
  const overCard = rows.find((r) => r.id === overId);
  if (!overCard && !isTarefaStatus(overId)) return null;
  const para = (overCard ? overCard.status : overId) as TarefaStatus;
  if (!overCard && para === de) return null;

  const colunaOriginal = ordenarPorPosicao(rows.filter((r) => r.status === para));
  const destino = colunaOriginal.filter((r) => r.id !== activeId);

  let indice = destino.length;
  if (overCard) {
    const indiceOver = destino.findIndex((r) => r.id === overId);
    const ativoEstavaAcima =
      para === de &&
      colunaOriginal.findIndex((r) => r.id === activeId) <
        colunaOriginal.findIndex((r) => r.id === overId);
    indice = ativoEstavaAcima ? indiceOver + 1 : indiceOver;
  }

  const seguinte = destino[indice];
  let iAnterior = indice - 1;
  // Pessoal: obras diferentes empatam em posicao e nenhum valor cabe entre elas; o card sobe acima do empate.
  if (seguinte && destino[iAnterior]?.obra_id !== seguinte.obra_id) {
    while (iAnterior >= 0 && destino[iAnterior].posicao >= seguinte.posicao) {
      iAnterior--;
    }
  }

  return {
    tarefaId: activeId,
    de,
    para,
    anteriorId: destino[iAnterior]?.id ?? null,
    seguinteId: seguinte?.id ?? null,
  };
}

/** Agrupa rows por coluna (na ordem KANBAN_COLUNAS), cada uma por posicao. */
export function agruparPorColuna<T extends CardOrdenavel>(
  rows: T[],
  colunas: readonly string[]
): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const c of colunas) out[c] = [];
  for (const r of ordenarPorPosicao(rows)) {
    if (out[r.status]) out[r.status].push(r);
  }
  return out;
}
