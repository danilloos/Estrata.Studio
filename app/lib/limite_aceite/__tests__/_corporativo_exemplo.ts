/**
 * Limites corporativos de EXEMPLO para os testes: o que um cliente grava no nível do cliente
 * (`limite_aceite`) por cima do default da norma. Valores fictícios de uma "Concessionária
 * Exemplo"; só os campos que o cliente muda (o resto herda a norma). Não é dado de nenhum cliente real.
 */
import type { LimiteTipo } from "../schema";

export interface OverrideExemplo {
  tipo: LimiteTipo;
  /** Só os campos que o cliente muda; o resto herda a norma. */
  valores: Readonly<Record<string, number>>;
  /** Rótulo do item no documento interno de exemplo. */
  item: string;
}

export const OVERRIDES_EXEMPLO: readonly OverrideExemplo[] = Object.freeze<OverrideExemplo[]>([
  // Vazios in situ de 3 a 8 % pela Gmm (a norma não limita o Vv de campo).
  { tipo: "vv_campo", item: "EX-14", valores: { vv_min_pct: 3, vv_max_pct: 8 } },
  // Macrotextura HS de 0,6 a 1,2 mm e nunca abaixo de 0,4 mm.
  { tipo: "textura_pista", item: "EX-20", valores: { hs_min_mm: 0.6, hs_max_mm: 1.2, hs_abs_min_mm: 0.4 } },
  // Umidade do agregado na usina: graúdo ≤ 3 % e miúdo ≤ 4 %.
  { tipo: "umidade_agregado", item: "EX-04", valores: { graudo_max_pct: 3, miudo_max_pct: 4 } },
]);
