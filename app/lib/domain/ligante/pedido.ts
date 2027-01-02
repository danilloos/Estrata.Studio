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

/** Entrega com a situação já derivada: é o que as somas leem. */
export type EntregaSituada = Pick<EntregaEntrada, "previstaT" | "recebimento"> & { situacao: SituacaoEntrega };

/** Soma com 3 casas (toneladas) para não carregar ruído de ponto flutuante. */
const t3 = (n: number): number => Math.round(n * 1000) / 1000;

/** Pedido em aberto: não encerrado e com menos recebido (confirmado) do que o pedido. Espelha a 0275. */
export function pedidoEmAberto(p: { encerrado: boolean; quantidadeT: number; recebidoT: number }): boolean {
  return !p.encerrado && t3(p.recebidoT) < t3(p.quantidadeT);
}

/** A quantidade da nota passa do que falta no pedido (só aviso na tela). */
export function passaDoQueFalta(quantidadeNotaT: number, faltaT: number): boolean {
  return t3(quantidadeNotaT) > t3(faltaT);
}

export function situacaoEntrega(e: Pick<EntregaEntrada, "cancelada" | "recebimento">): SituacaoEntrega {
  if (e.cancelada) return "cancelada";
  return e.recebimento && !e.recebimento.anulado ? "recebida" : "a_caminho";
}

export function somaACaminho(entregas: readonly EntregaSituada[]): number {
  return t3(entregas.reduce((s, e) => (e.situacao === "a_caminho" ? s + e.previstaT : s), 0));
}

export function resumoPedido(p: { quantidadeT: number; encerrado: boolean; entregas: readonly EntregaSituada[] }) {
  const recebidoT = t3(p.entregas.reduce((s, e) => (e.situacao === "recebida" ? s + (e.recebimento?.pesoT ?? 0) : s), 0));
  const aCaminhoT = somaACaminho(p.entregas);
  const faltaT = Math.max(0, t3(p.quantidadeT - recebidoT - aCaminhoT));
  const situacao: SituacaoPedido = p.encerrado
    ? "encerrado"
    : aCaminhoT > 0 || p.entregas.some((e) => e.situacao === "a_caminho")
      ? "a_caminho"
      : recebidoT >= p.quantidadeT
        ? "recebido"
        : recebidoT > 0
          ? "recebido_em_parte"
          : "pedido";
  return { situacao, recebidoT, aCaminhoT, faltaT };
}
