import { formatDecimal, formatDecimalAte } from "./format";
import type { StatusBadgeStatus } from "./types";

/** Cálculo puro de contrato (0270): situação pela vigência, total e rótulos de valor. "Hoje" vem sempre por parâmetro. */

export type SituacaoContrato = "vigente" | "vence_em_60_dias" | "vencido" | "nao_iniciado" | "encerrado";

export const SITUACAO_CONTRATO_BADGE: Record<SituacaoContrato, { status: StatusBadgeStatus; label: string }> = {
  vigente: { status: "valido", label: "Vigente" },
  vence_em_60_dias: { status: "atencao", label: "Vence em até 60 dias" },
  vencido: { status: "reprovado", label: "Vencido" },
  nao_iniciado: { status: "nao_iniciada", label: "Não iniciado" },
  encerrado: { status: "obsoleto", label: "Encerrado" },
};

/** Fuso em que "hoje" vale para a vigência do contrato. */
export const FUSO_CONTRATO = "America/Bahia";

const DIAS_AVISO = 60;

function dias(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** Datas yyyy-mm-dd. O último dia da vigência ainda vale; encerrado vence qualquer data. */
export function situacaoContrato(vigIni: string, vigFim: string, encerradoEm: string | null, hoje: string): SituacaoContrato {
  if (encerradoEm) return "encerrado";
  if (dias(vigIni) > dias(hoje)) return "nao_iniciado";
  const faltam = dias(vigFim) - dias(hoje);
  if (faltam < 0) return "vencido";
  return faltam <= DIAS_AVISO ? "vence_em_60_dias" : "vigente";
}

/**
 * Soma quantidade x preço vigente; serviço sem preço não soma. Conta exata em inteiros (quantidade tem até 3 casas, preço
 * até 4): cada produto vale milésimo x décimo de milésimo, a soma é feita sem perda e o arredondamento para centavos
 * (meio centavo sobe) acontece UMA vez, no fim, como o `sum(quantidade * preco)` do banco.
 */
export function totalContrato(servicos: { quantidade: number; preco: number | null }[]): number {
  let soma = 0n; // unidade: 1e-7 real
  for (const s of servicos) {
    if (s.preco == null) continue;
    soma += BigInt(Math.round(s.quantidade * 1000)) * BigInt(Math.round(s.preco * 10000));
  }
  const centavos = (soma + 50_000n) / 100_000n; // 1e5 unidades = 1 centavo
  return Number(centavos) / 100;
}

/** Preço unitário: de 2 a 4 casas. */
export function formatPreco(valor: number): string {
  const curto = formatDecimalAte(valor, 4);
  const casas = curto.includes(",") ? curto.split(",")[1].length : 0;
  return `R$ ${formatDecimal(valor, Math.max(2, casas))}`;
}

export function formatTotal(valor: number): string {
  return `R$ ${formatDecimal(valor, 2)}`;
}

/** "sem acesso ao valor" (preço negado) e "sem preço" (serviço sem linha de preço) são coisas diferentes. */
export function rotuloValor(valor: number | null | undefined, podeVer: boolean, formatador: (v: number) => string = formatPreco): string {
  if (!podeVer) return "sem acesso ao valor";
  if (valor == null) return "sem preço";
  return formatador(valor);
}
