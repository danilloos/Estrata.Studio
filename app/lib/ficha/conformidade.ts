/**
 * Conformidade da ficha a partir do cálculo salvo (T-234, painel de fichas).
 *
 * Convenção do catálogo: as saídas binárias de status terminam em `_status`, `_atendido` ou `_conforme` e valem
 * 1 (atende) ou 0 (não atende); nulo = sem dado. Qualquer 0 → não conforme; só 1 → conforme; nenhuma → sem status.
 * Saídas de texto (classificação) e contagens (`*_avaliados`) não entram.
 */
export type ConformidadeFicha = "conforme" | "nao_conforme" | "sem_status";

export const CONFORMIDADES: readonly ConformidadeFicha[] = ["conforme", "nao_conforme", "sem_status"];

export const CONFORMIDADE_LABEL: Readonly<Record<ConformidadeFicha, string>> = {
  conforme: "Conforme",
  nao_conforme: "Não conforme",
  sem_status: "Sem status",
};

const SAIDA_BINARIA = /(_status|_atendido|_conforme)$/;

export function isConformidade(v: string): v is ConformidadeFicha {
  return (CONFORMIDADES as readonly string[]).includes(v);
}

export function conformidadeDoCalculo(resultadoCalc: Readonly<Record<string, unknown>> | null | undefined): ConformidadeFicha {
  if (!resultadoCalc) return "sem_status";
  let achou = false;
  for (const [nome, valor] of Object.entries(resultadoCalc)) {
    if (!SAIDA_BINARIA.test(nome)) continue;
    if (valor === 0) return "nao_conforme";
    if (valor === 1) achou = true;
  }
  return achou ? "conforme" : "sem_status";
}
