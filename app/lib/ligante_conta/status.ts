/**
 * Conta de ligante: rótulos, amostras do `StatusBadge` e a lista de chegadas que a tela oferece.
 * As situações vêm de `lib/domain/ligante/pedido` (cálculo puro); aqui só o que a tela mostra.
 */
import type { SituacaoEntrega, SituacaoPedido } from "@/lib/domain/ligante/pedido";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import { formatDecimalAte } from "@/lib/domain/format";
import type { ContaVista } from "./schema";

export const SITUACOES_PEDIDO: readonly SituacaoPedido[] = ["pedido", "a_caminho", "recebido_em_parte", "recebido", "encerrado"];

export const ROTULO_PEDIDO: Record<SituacaoPedido, string> = {
  pedido: "Pedido",
  a_caminho: "A caminho",
  recebido_em_parte: "Recebido em parte",
  recebido: "Recebido",
  encerrado: "Encerrado",
};

export const STATUS_PEDIDO: Record<SituacaoPedido, StatusBadgeStatus> = {
  pedido: "planejada",
  a_caminho: "em_andamento",
  recebido_em_parte: "atencao",
  recebido: "concluida",
  encerrado: "obsoleto",
};

export const ROTULO_ENTREGA: Record<SituacaoEntrega, string> = { a_caminho: "A caminho", recebida: "Recebida", cancelada: "Cancelada" };

export const STATUS_ENTREGA: Record<SituacaoEntrega, StatusBadgeStatus> = {
  a_caminho: "em_andamento",
  recebida: "concluida",
  cancelada: "obsoleto",
};

export interface OpcaoDeChegada {
  alvo: "entrega" | "pedido";
  id: string;
  titulo: string;
  detalhe: string;
  tanques: { id: string; codigo: string }[];
}

/**
 * O que o formulário de chegada oferece: primeiro as entregas a caminho (chegada ainda não confirmada),
 * depois os pedidos abertos sem caminhão a caminho (o banco recusa receber direto do pedido que já tem caminhão marcado).
 * Entrega recebida, cancelada ou com chegada anulada não entra (a anulada só o gestor corrige). Pedido já recebido por
 * completo também não: se vier caminhão a mais, o gestor ou o operador marca a caminho e ele aparece.
 */
export function opcoesDeChegada(contas: readonly ContaVista[]): OpcaoDeChegada[] {
  const aCaminho: OpcaoDeChegada[] = [];
  const abertos: OpcaoDeChegada[] = [];
  for (const c of contas) {
    for (const p of c.pedidos) {
      if (p.situacao === "encerrado") continue;
      const titulo = `Pedido ${p.numero}, ${c.liganteNome}`;
      let temCaminho = false;
      for (const e of p.entregas) {
        if (e.situacao !== "a_caminho") continue;
        temCaminho = true;
        if (e.recebimento?.anulado) continue;
        aCaminho.push({ alvo: "entrega", id: e.id, titulo, detalhe: `${c.usinaNome}. ${formatDecimalAte(e.previstaT, 3)} t a caminho`, tanques: c.tanques });
      }
      if (!temCaminho && p.situacao !== "recebido") abertos.push({ alvo: "pedido", id: p.id, titulo, detalhe: `${c.usinaNome}. Aberto, sem caminhão marcado`, tanques: c.tanques });
    }
  }
  return [...aCaminho, ...abertos];
}
