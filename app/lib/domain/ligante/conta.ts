/** Situação da conta de ligante a partir do saldo teórico e do mínimo (0250). Cálculo puro; só avisa, nunca bloqueia. */
export type SituacaoConta = "nao_aberta" | "em_dia" | "saldo_baixo" | "divergencia";

/** `saldoT` nulo: a conta ainda não abriu (nenhuma medição de tanque). */
export function situacaoConta({ saldoT, minimoT }: { saldoT: number | null; minimoT: number | null }): SituacaoConta {
  if (saldoT === null) return "nao_aberta";
  if (saldoT < 0) return "divergencia";
  return minimoT !== null && saldoT < minimoT ? "saldo_baixo" : "em_dia";
}

/** Diferença da medição em % do saldo teórico; sem teórico positivo não há porcentagem que faça sentido. */
export function diferencaPct(diferencaT: number | null, teoricoT: number | null): number | null {
  return diferencaT === null || teoricoT === null || teoricoT <= 0 ? null : (diferencaT / teoricoT) * 100;
}
