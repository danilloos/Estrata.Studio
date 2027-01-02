/**
 * Conta de ligante: rótulos, amostras do `StatusBadge` e a lista de chegadas que a tela oferece.
 * As situações vêm de `lib/domain/ligante/pedido` (cálculo puro); aqui só o que a tela mostra.
 */
import type { SituacaoConta } from "@/lib/domain/ligante/conta";
import type { SituacaoEntrega, SituacaoPedido } from "@/lib/domain/ligante/pedido";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import { formatDecimalAte } from "@/lib/domain/format";
import { paraCampoLocal } from "@/lib/domain/testemunho/extracao";
import type { ContaVista, MovimentoVista, RecebimentoVista } from "./schema";

/** Toneladas para a tela: vírgula decimal, sinal de menos de verdade (zero não leva sinal) e espaço que não quebra a linha. */
export const textoT = (n: number) => `${formatDecimalAte(n || 0, 3).replace("-", "−")}\u00a0t`;
/** Percentual com 1 casa e sinal de menos de verdade: "−1,9%". */
export const textoPct = (n: number) => `${formatDecimalAte(n, 1).replace("-", "−")}%`;
/** Instante do banco → "10/12", no dia de Brasília. */
export function diaMes(instante: string): string {
  const [, mes, dia] = paraCampoLocal(instante).slice(0, 10).split("-");
  return `${dia}/${mes}`;
}
/** Instante do banco → "16/12, 7h" ou "16/12, 7h05", no horário de Brasília. */
export function diaHora(instante: string): string {
  const [h, min] = paraCampoLocal(instante).slice(11, 16).split(":");
  return `${diaMes(instante)}, ${Number(h)}h${min === "00" ? "" : min}`;
}
export const textoTComSinal = (n: number) => (n > 0 ? `+${textoT(n)}` : textoT(n));

/** Nota da chegada: "131, série 1". Chegada de antes da 0255 não tem a série. */
export const textoNota = (r: Pick<RecebimentoVista, "notaNumero" | "notaSerie"> | null) =>
  r?.notaNumero ? `${r.notaNumero}, ${r.notaSerie ? `série ${r.notaSerie}` : "série não informada"}` : "Sem nota";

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

/** O ligante de uma usina inteira (lista e mapa): a pior situação entre as contas dela, ou por que não há situação. */
export type LiganteUsina = SituacaoConta | "sem_conta" | "indisponivel";

export const ROTULO_LIGANTE_USINA: Record<LiganteUsina, string> = { ...ROTULO_CONTA, sem_conta: "Sem conta", indisponivel: "Não disponível" };

/** Quantas contas pedem atenção do gestor. */
export interface AvisoSaldo {
  saldoBaixo: number;
  divergencia: number;
}

/** "2 contas de ligante com saldo baixo e 1 com divergência." */
export function textoAvisoSaldo({ saldoBaixo, divergencia }: AvisoSaldo): string {
  const contas = (n: number) => (n === 1 ? "1 conta" : `${n} contas`) + " de ligante";
  if (saldoBaixo === 0) return `${contas(divergencia)} com divergência.`;
  return `${contas(saldoBaixo)} com saldo baixo${divergencia > 0 ? ` e ${divergencia} com divergência` : ""}.`;
}

/** Chegada, lote ou saída de antes do ajuste mudou depois dele: o ajuste gravado já não leva o saldo ao medido. A folga cobre o arredondamento a 3 casas. */
export const mudouDepoisDoAjuste = (m: MovimentoVista) =>
  m.decisao === "ajustar" && m.t !== null && m.medidoT !== null && m.teoricoT !== null && Math.abs(m.medidoT - m.teoricoT - m.t) > 0.0015;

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
    case "medicao": {
      if (!m.decisao && m.medidoT === null) return { titulo: "Medição do tanque", detalhe: "Sem toneladas: faltou a densidade a 20 °C ou a medida ficou fora da tabela." };
      const valores = m.medidoT === null || m.teoricoT === null ? null : `Medido ${textoT(m.medidoT)}, teórico ${textoT(m.teoricoT)}`;
      if (!m.decisao) return { titulo: "Medição do tanque", detalhe: valores };
      return { titulo: m.decisao === "ajustar" ? "Ajuste por medição" : "Medição mantida sem ajuste", detalhe: [valores, m.detalhe].filter(Boolean).join(". ") || null };
    }
  }
}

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
  /** A entrega nasceu de uma nota fiscal: a chegada confere número e série com ela. */
  comNota: boolean;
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
        const detalhe = `${c.usinaNome}. ${textoT(e.previstaT)} a caminho${e.comNota ? ", com nota fiscal" : ""}`;
        aCaminho.push({ alvo: "entrega", id: e.id, titulo, detalhe, tanques: c.tanques, saldoT, comNota: e.comNota });
      }
      if (!temCaminho && p.situacao !== "recebido") abertos.push({ alvo: "pedido", id: p.id, titulo, detalhe: `${c.usinaNome}. Aberto, sem caminhão marcado`, tanques: c.tanques, saldoT, comNota: false });
    }
  }
  return [...aCaminho, ...abertos];
}
