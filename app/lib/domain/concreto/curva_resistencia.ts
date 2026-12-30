/**
 * Resistência que se espera do concreto antes de 28 dias: fc(t) = fck × exp{s × [1 − √(28/t)]}.
 *
 * O coeficiente `s` muda com o fck e com a velocidade do cimento. Tabela do Eurocode 2:2023 e do fib Model Code 2020, lida em
 * fonte secundária (Boni e Helene, IBRACON 2024; Boni, dissertação, 2025). CONFERIR na íntegra das normas, inclusive se o limite
 * de faixa é pelo fck (usado aqui) ou pela resistência média. A NBR 6118 (12.3.3) usa a mesma equação com `s` só pelo cimento:
 * 0,38 (CP III e IV), 0,25 (CP I e II) e 0,20 (CP V).
 *
 * Serve de alerta: a aceitação do lote continua sendo aos 28 dias. Depois de 28 dias vale o fck inteiro.
 */

export const CLASSES_CIMENTO = ["lento", "normal", "rapido"] as const;
export type ClasseCimento = (typeof CLASSES_CIMENTO)[number];

export const ROTULO_CIMENTO: Record<ClasseCimento, string> = {
  lento: "Lento (CP III e CP IV)",
  normal: "Normal (CP I e CP II)",
  rapido: "Rápido (CP V-ARI)",
};

const FCK_ATE = 35;
const FCK_ALTO = 60;
/** `s` por faixa de fck: até 35 MPa, entre 35 e 60, e de 60 em diante. */
const S: Record<ClasseCimento, readonly [number, number, number]> = {
  lento: [0.6, 0.5, 0.4],
  normal: [0.5, 0.4, 0.3],
  rapido: [0.3, 0.2, 0.1],
};

export const classeCimento = (v: unknown): ClasseCimento => CLASSES_CIMENTO.find((c) => c === v) ?? "normal";

export function coeficienteS(fckMpa: number, cimento: ClasseCimento): number {
  return S[cimento][fckMpa <= FCK_ATE ? 0 : fckMpa < FCK_ALTO ? 1 : 2];
}

/** Parte do fck esperada na idade, de 0 a 1; `null` antes de 1 dia, onde a equação não vale. */
export function fracaoNaIdade(idadeDias: number, s: number): number | null {
  if (!(idadeDias >= 1)) return null;
  return Math.E ** (s * (1 - Math.sqrt(28 / Math.min(idadeDias, 28))));
}

/** Em MPa, com uma casa, como o resultado da ficha. */
export function resistenciaEsperada(fckMpa: number, idadeDias: number, cimento: ClasseCimento): number | null {
  if (!(fckMpa > 0)) return null;
  const fracao = fracaoNaIdade(idadeDias, coeficienteS(fckMpa, cimento));
  return fracao === null ? null : Math.round(fckMpa * fracao * 10) / 10;
}

const porFaixa = (c: ClasseCimento) =>
  `(fck_projeto_mpa <= ${FCK_ATE} ? ${S[c][0]} : fck_projeto_mpa < ${FCK_ALTO} ? ${S[c][1]} : ${S[c][2]})`;

/** A mesma conta para o avaliador de fórmulas das fichas. `|| 0`: cimento não informado vale como normal. */
export const EXPR_COEFICIENTE_S =
  `(classe_cimento == "lento" || 0) ? ${porFaixa("lento")} : (classe_cimento == "rapido" || 0) ? ${porFaixa("rapido")} : ${porFaixa("normal")}`;

/** `min` ignora idade vazia: sem idade, a ficha cobra o fck inteiro. */
export const EXPR_ESPERADA =
  `round(fck_projeto_mpa * (material == "estabilizado" ? 1 : min(idade_dias, 28) < 1 ? sqrt(-1) : ${Math.E} ** (fc_coeficiente_s * (1 - sqrt(28 / min(idade_dias, 28))))) * 10) / 10`;
