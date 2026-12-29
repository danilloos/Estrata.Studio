/**
 * Situação do pedido de ligante, derivada das entregas (nunca gravada). Cálculo puro.
 * Espelha a regra do banco (0249): a chegada válida é a de maior número; anulada volta a valer como a caminho.
 */
export type SituacaoEntrega = "a_caminho" | "recebida" | "cancelada";
export type SituacaoPedido = "pedido" | "a_caminho" | "recebido_em_parte" | "recebido" | "encerrado";

export interface EntregaEntrada {
  previstaT: number;
  cancelada: boolean;
  /** Chegada válida (a de maior número) ou null se não houve. */
  recebimento: { pesoT: number; anulado: boolean } | null;
}

/** Soma com 3 casas (toneladas) para não carregar ruído de ponto flutuante. */
const t3 = (n: number): number => Math.round(n * 1000) / 1000;

export function situacaoEntrega(e: EntregaEntrada): SituacaoEntrega {
  if (e.cancelada) return "cancelada";
  return e.recebimento && !e.recebimento.anulado ? "recebida" : "a_caminho";
}

export function somaACaminho(entregas: readonly EntregaEntrada[]): number {
  return t3(entregas.reduce((s, e) => (situacaoEntrega(e) === "a_caminho" ? s + e.previstaT : s), 0));
}

export function resumoPedido(p: { quantidadeT: number; encerrado: boolean; entregas: readonly EntregaEntrada[] }) {
  const recebidoT = t3(p.entregas.reduce((s, e) => (situacaoEntrega(e) === "recebida" ? s + (e.recebimento?.pesoT ?? 0) : s), 0));
  const aCaminhoT = somaACaminho(p.entregas);
  const faltaT = Math.max(0, t3(p.quantidadeT - recebidoT - aCaminhoT));
  const situacao: SituacaoPedido = p.encerrado
    ? "encerrado"
    : aCaminhoT > 0 || p.entregas.some((e) => situacaoEntrega(e) === "a_caminho")
      ? "a_caminho"
      : recebidoT >= p.quantidadeT
        ? "recebido"
        : recebidoT > 0
          ? "recebido_em_parte"
          : "pedido";
  return { situacao, recebidoT, aCaminhoT, faltaT };
}
