/**
 * Conta de ligante: rótulos, amostras do `StatusBadge` e a lista de chegadas que a tela oferece.
 * As situações vêm de `lib/domain/ligante/pedido` (cálculo puro); aqui só o que a tela mostra.
 */
import type { SituacaoConta } from "@/lib/domain/ligante/conta";
import type { SituacaoEntrega, SituacaoPedido } from "@/lib/domain/ligante/pedido";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import { formatDecimalAte } from "@/lib/domain/format";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import type { ContaVista, MovimentoVista } from "./schema";

/** Toneladas para a tela: vírgula decimal, sinal de menos de verdade (zero não leva sinal) e espaço que não quebra a linha. */
export const textoT = (n: number) => `${formatDecimalAte(n || 0, 3).replace("-", "−")}\u00a0t`;
/** Instante do banco → "10/12", no dia de Brasília. */
export function diaMes(instante: string): string {
  const [, mes, dia] = paraCampoLocal(instante).slice(0, 10).split("-");
  return `${dia}/${mes}`;
}
export const textoTComSinal = (n: number) => (n > 0 ? `+${textoT(n)}` : textoT(n));

export const ROTULO_CONTA: Record<SituacaoConta, string> = {
  nao_aberta: "Conta não aberta",
  em_dia: "Em dia",
  saldo_baixo: "Saldo baixo",
  divergencia: "Divergência a explicar",
};

export const STATUS_CONTA: Record<SituacaoConta, StatusBadgeStatus> = {
  nao_aberta: "nao_iniciada",
  em_dia: "concluida",
  saldo_baixo: "atencao",
  divergencia: "nao-conforme",
};

/** Linha do extrato em palavras: o que aconteceu e, embaixo, o dado que explica. */
export function descricaoMovimento(m: MovimentoVista): { titulo: string; detalhe: string | null } {
  switch (m.tipo) {
    case "abertura":
      return { titulo: "Abertura por medição", detalhe: null };
    case "chegada":
      return {
        titulo: m.notaNumero ? `Chegada, nota ${m.notaNumero}` : "Chegada",
        detalhe: [m.pedidoNumero !== null && `Pedido ${m.pedidoNumero}`, m.tanqueCodigo && `tanque ${m.tanqueCodigo}`].filter(Boolean).join(", ") || null,
      };
    case "consumo":
      return {
        titulo: `Lote ${m.loteCodigo ?? ""}`.trim(),
        detalhe: m.massaT === null || m.teorPct === null ? null : `${textoT(m.massaT)} de massa com ${formatDecimalAte(m.teorPct, 3)}% de ligante`,
      };
    case "saida_direta":
      return { titulo: "Saída direta para a pista", detalhe: m.detalhe };
    case "medicao":
      if (m.decisao) return { titulo: m.decisao === "ajustar" ? "Ajuste por medição" : "Medição mantida sem ajuste", detalhe: m.detalhe };
      return {
        titulo: "Medição do tanque",
        detalhe: m.medidoT === null || m.teoricoT === null ? null : `Medido ${textoT(m.medidoT)}, teórico ${textoT(m.teoricoT)}`,
      };
  }
}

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
  /** Saldo teórico da conta de hoje; nulo = conta não aberta. */
  saldoT: number | null;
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
    const saldoT = c.saldo?.saldoT ?? null;
    for (const p of c.pedidos) {
      if (p.situacao === "encerrado") continue;
      const titulo = `Pedido ${p.numero}, ${c.liganteNome}`;
      let temCaminho = false;
      for (const e of p.entregas) {
        if (e.situacao !== "a_caminho") continue;
        temCaminho = true;
        if (e.recebimento?.anulado) continue;
        aCaminho.push({ alvo: "entrega", id: e.id, titulo, detalhe: `${c.usinaNome}. ${textoT(e.previstaT)} a caminho`, tanques: c.tanques, saldoT });
      }
      if (!temCaminho && p.situacao !== "recebido") abertos.push({ alvo: "pedido", id: p.id, titulo, detalhe: `${c.usinaNome}. Aberto, sem caminhão marcado`, tanques: c.tanques, saldoT });
    }
  }
  return [...aCaminho, ...abertos];
}
