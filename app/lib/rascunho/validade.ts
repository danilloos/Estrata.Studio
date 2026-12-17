/**
 * Validade do rascunho (decisão do dono): vale até o FIM DO DIA SEGUINTE ao da última edição, no fuso do aparelho
 * (entre cerca de 24 e 48 horas, conforme a hora da edição). Função pura: o relógio entra por parâmetro.
 */

/** Primeiro instante em que o rascunho já está vencido: 00:00 do segundo dia depois da edição, no fuso do aparelho. */
export function fimDaValidade(salvoEm: number): number {
  const d = new Date(salvoEm);
  // `new Date(a, m, dia + 2)` anda por dia de calendário, então a troca de horário de verão não desloca a meia-noite.
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 2).getTime();
}

export function rascunhoVencido(salvoEm: number, agora: number): boolean {
  return agora >= fimDaValidade(salvoEm);
}
