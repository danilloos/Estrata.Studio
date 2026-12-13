/**
 * Regras normativas R11–R44 (T-31).
 *
 * Fonte: tabela consolidada de regras por ID (mais granular que o
 * range-summary do `SPECS-Pavicycle.studio.md §M5-Lab` §3), usada aqui como
 * fonte de verdade para o mapeamento `aplicaA`.
 *
 * Modelagem por dados (recomendação §5.2 da fonte): cada regra é um
 * constraint paramétrico `{parametro, operador, valMin?, valMax?}`, não
 * um `if/else` por norma. `avaliaEnsaio()` é o único motor de avaliação —
 * adicionar uma norma nova é um INSERT no array `REGRAS_R11_R44`, não um
 * novo handler de código.
 *
 * R1–R10 (Módulo 4) já existem em
 * `lib/domain/usinagem/regras.ts` — fora de escopo aqui.
 */

import type { CalcResultado } from "../types";
import type { EnsaioEtapa, EnsaioFamilia } from "../../ensaio/status";
import { formatDecimal } from "../format";

// ──────────────────────────────────────────────────────────────────────
// Tipos
// ──────────────────────────────────────────────────────────────────────

export type OperadorRegra = "faixa" | "min" | "max" | "booleano" | "tolerancia";

export interface AplicaA {
  familia: EnsaioFamilia;
  etapa: EnsaioEtapa;
}

export interface RegraNormativa {
  id: string;
  norma: string;
  descricao: string;
  parametro: string;
  operador: OperadorRegra;
  valMin?: number;
  valMax?: number;
  /** Para `operador: "tolerancia"` — desvio máximo admitido em relação ao valor de referência (projeto/alvo). */
  valTolerancia?: number;
  /** Para `operador: "booleano"` — valor esperado (ex.: R44 controle deflectométrico obrigatório = true). */
  valorBooleano?: boolean;
  unidade?: string;
  aplicaA: readonly AplicaA[];
}

export interface AvaliaEnsaioResultado {
  aprovado: boolean;
  /** Distância à borda mais próxima do limite normativo (positiva = dentro da faixa). `null` quando não aplicável (ex.: booleano). */
  margem: number | null;
  calculo?: CalcResultado;
}

// ──────────────────────────────────────────────────────────────────────
// Combos de aplicação reutilizados (evita repetição — §5.2)
// ──────────────────────────────────────────────────────────────────────

const LAB_MISTURA: readonly AplicaA[] = [{ familia: "misturas_asfalticas", etapa: "laboratorio" }];
const LAB_MISTURA_LIGANTE: readonly AplicaA[] = [
  { familia: "misturas_asfalticas", etapa: "laboratorio" },
  { familia: "ligantes", etapa: "laboratorio" },
];
const LAB_MISTURA_SOLO: readonly AplicaA[] = [
  { familia: "misturas_asfalticas", etapa: "laboratorio" },
  { familia: "solos_agregados", etapa: "laboratorio" },
];
const APLIC_MISTURA: readonly AplicaA[] = [{ familia: "misturas_asfalticas", etapa: "aplicacao" }];

// ──────────────────────────────────────────────────────────────────────
// Catálogo — 34 regras (R11–R44)
// ──────────────────────────────────────────────────────────────────────

export const REGRAS_R11_R44: readonly RegraNormativa[] = [
  // CAP polimérico SBS (R11–R17)
  { id: "R11", norma: "CAP polímero SBS", descricao: "Penetração do CAP polímero (25°C, 100g, 5s)", parametro: "penetracao_cap_polimero", operador: "faixa", valMin: 40, valMax: 70, unidade: "dm", aplicaA: LAB_MISTURA_LIGANTE },
  { id: "R12", norma: "CAP polímero SBS", descricao: "Recuperação elástica do CAP polímero (25°C)", parametro: "recuperacao_elastica_polimero", operador: "min", valMin: 85, unidade: "%", aplicaA: LAB_MISTURA_LIGANTE },
  { id: "R13", norma: "CAP polímero SBS", descricao: "Viscosidade Brookfield 135°C (CAP polímero)", parametro: "viscosidade_brookfield_135_polimero", operador: "faixa", valMin: 900, valMax: 1800, unidade: "cP", aplicaA: LAB_MISTURA_LIGANTE },
  { id: "R14", norma: "CAP polímero SBS", descricao: "Temperatura de aplicação do ligante polímero", parametro: "temperatura_aplicacao_polimero", operador: "faixa", valMin: 160, valMax: 170, unidade: "°C", aplicaA: APLIC_MISTURA },
  { id: "R15", norma: "CAP polímero SBS", descricao: "Vazios CBUQ (rolamento, CAP polímero)", parametro: "vazios_cbuq_rolamento", operador: "faixa", valMin: 3, valMax: 5, unidade: "%", aplicaA: LAB_MISTURA },
  { id: "R16", norma: "CAP polímero SBS", descricao: "Estabilidade Marshall CBUQ polímero", parametro: "estabilidade_marshall_polimero", operador: "min", valMin: 500, unidade: "Kgf", aplicaA: LAB_MISTURA },
  { id: "R17", norma: "CAP polímero SBS", descricao: "GC (Grau de Compactação) aceito — CBUQ polímero", parametro: "gc_cbuq_polimero", operador: "faixa", valMin: 97, valMax: 101, unidade: "%", aplicaA: APLIC_MISTURA },

  // Asfalto-borracha (R18–R25)
  { id: "R18", norma: "Asfalto-borracha", descricao: "Teor mínimo de borracha no ligante", parametro: "teor_borracha", operador: "min", valMin: 15, unidade: "%", aplicaA: LAB_MISTURA_LIGANTE },
  { id: "R19", norma: "Asfalto-borracha", descricao: "Viscosidade Brookfield 175°C (CAP borracha)", parametro: "viscosidade_brookfield_175_borracha", operador: "faixa", valMin: 1400, valMax: 1800, unidade: "cP", aplicaA: LAB_MISTURA_LIGANTE },
  { id: "R20", norma: "Asfalto-borracha", descricao: "Estabilidade Marshall (asfalto-borracha, rolamento)", parametro: "estabilidade_marshall_borracha_rolamento", operador: "min", valMin: 800, unidade: "Kgf", aplicaA: LAB_MISTURA },
  { id: "R21", norma: "Asfalto-borracha", descricao: "Estabilidade Marshall (asfalto-borracha, binder/gap)", parametro: "estabilidade_marshall_borracha_binder", operador: "min", valMin: 700, unidade: "Kgf", aplicaA: LAB_MISTURA },
  { id: "R22", norma: "Asfalto-borracha", descricao: "DUI (Dano por Umidade Induzida) — asfalto-borracha", parametro: "dui_borracha", operador: "min", valMin: 0.7, unidade: "razão", aplicaA: LAB_MISTURA_LIGANTE },
  { id: "R23", norma: "Asfalto-borracha", descricao: "Temperatura do ligante asfalto-borracha", parametro: "temperatura_ligante_borracha", operador: "faixa", valMin: 170, valMax: 180, unidade: "°C", aplicaA: APLIC_MISTURA },
  { id: "R24", norma: "Asfalto-borracha", descricao: "Tempo máximo usinagem→aplicação (asfalto-borracha)", parametro: "tempo_max_usinagem_aplicacao_borracha", operador: "max", valMax: 8, unidade: "h", aplicaA: APLIC_MISTURA },
  { id: "R25", norma: "Asfalto-borracha", descricao: "GC aceito (asfalto-borracha, sem teto)", parametro: "gc_asfalto_borracha", operador: "min", valMin: 97, unidade: "%", aplicaA: APLIC_MISTURA },

  // Mistura morna WMA (R26–R30)
  { id: "R26", norma: "Mistura morna (WMA)", descricao: "Redução mínima de temperatura WMA vs. mistura a quente", parametro: "reducao_temperatura_wma", operador: "min", valMin: 28, unidade: "°C", aplicaA: APLIC_MISTURA },
  { id: "R27", norma: "Mistura morna (WMA)", descricao: "Temperatura mesa acabadora WMA (ambiente ≤ 10°C)", parametro: "temp_mesa_acabadora_wma_frio", operador: "min", valMin: 125, unidade: "°C", aplicaA: APLIC_MISTURA },
  { id: "R28", norma: "Mistura morna (WMA)", descricao: "Temperatura mesa acabadora WMA (ambiente > 10°C)", parametro: "temp_mesa_acabadora_wma_ameno", operador: "min", valMin: 120, unidade: "°C", aplicaA: APLIC_MISTURA },
  { id: "R29", norma: "Mistura morna (WMA)", descricao: "Estabilidade Marshall WMA (rolamento)", parametro: "estabilidade_marshall_wma_rolamento", operador: "min", valMin: 800, unidade: "Kgf", aplicaA: LAB_MISTURA },
  { id: "R30", norma: "Mistura morna (WMA)", descricao: "Permite aplicação com temperatura ambiente < 15°C", parametro: "permite_aplicacao_frio_wma", operador: "booleano", valorBooleano: true, aplicaA: APLIC_MISTURA },

  // Microrrevestimento (R31–R35)
  { id: "R31", norma: "Microrrevestimento", descricao: "Los Angeles (microrrevestimento)", parametro: "los_angeles_microrrevestimento", operador: "max", valMax: 30, unidade: "%", aplicaA: LAB_MISTURA_SOLO },
  { id: "R32", norma: "Microrrevestimento", descricao: "Asfalto residual sobre agregado seco (microrrevestimento)", parametro: "asfalto_residual_microrrevestimento", operador: "faixa", valMin: 5.5, valMax: 10.5, unidade: "%", aplicaA: LAB_MISTURA_SOLO },
  { id: "R33", norma: "Microrrevestimento", descricao: "Tolerância teor de ligante (microrrevestimento)", parametro: "teor_ligante_microrrevestimento", operador: "tolerancia", valTolerancia: 0.2, unidade: "%", aplicaA: LAB_MISTURA_SOLO },
  { id: "R34", norma: "Microrrevestimento", descricao: "Coesão mín. 30min (microrrevestimento Tipo II/III)", parametro: "coesao_30min_microrrevestimento", operador: "min", valMin: 20, unidade: "Kg.cm", aplicaA: LAB_MISTURA_SOLO },
  { id: "R35", norma: "Microrrevestimento", descricao: "Umidade relativa máxima para execução (microrrevestimento)", parametro: "umidade_relativa_execucao_microrrevestimento", operador: "max", valMax: 80, unidade: "%", aplicaA: APLIC_MISTURA },

  // Tratamentos superficiais (R36–R40)
  { id: "R36", norma: "Tratamentos superficiais", descricao: "Los Angeles retido #4 (tratamentos superficiais)", parametro: "los_angeles_retido4_ts", operador: "max", valMax: 40, unidade: "%", aplicaA: LAB_MISTURA },
  { id: "R37", norma: "Tratamentos superficiais", descricao: "Homométrica d/D (> 2000 VDM)", parametro: "homometrica_dD_ts", operador: "min", valMin: 0.65, unidade: "razão", aplicaA: LAB_MISTURA },
  { id: "R38", norma: "Tratamentos superficiais", descricao: "Tolerância taxa de ligante (tratamentos superficiais)", parametro: "taxa_ligante_ts", operador: "tolerancia", valTolerancia: 0.2, unidade: "l/m²", aplicaA: APLIC_MISTURA },
  { id: "R39", norma: "Tratamentos superficiais", descricao: "Tolerância taxa de agregado (tratamentos superficiais)", parametro: "taxa_agregado_ts", operador: "tolerancia", valTolerancia: 1.5, unidade: "kg/m²", aplicaA: APLIC_MISTURA },
  { id: "R40", norma: "Tratamentos superficiais", descricao: "Taxa CAP borracha TSS", parametro: "taxa_cap_borracha_tss", operador: "faixa", valMin: 1.2, valMax: 1.8, unidade: "kg/m²", aplicaA: APLIC_MISTURA },

  // Pré-misturado a quente (R41–R44)
  { id: "R41", norma: "Pré-misturado a quente (PMQ)", descricao: "Teor de ligante PMQ (faixas 12,5mm)", parametro: "teor_ligante_pmq", operador: "faixa", valMin: 3.0, valMax: 4.0, unidade: "%", aplicaA: LAB_MISTURA },
  { id: "R42", norma: "Pré-misturado a quente (PMQ)", descricao: "Vazios PMQ", parametro: "vazios_pmq", operador: "faixa", valMin: 7, valMax: 10, unidade: "%", aplicaA: LAB_MISTURA },
  { id: "R43", norma: "Pré-misturado a quente (PMQ)", descricao: "Tempo de mistura úmida (usina PMQ)", parametro: "tempo_mistura_umida_pmq", operador: "min", valMin: 40, unidade: "s", aplicaA: APLIC_MISTURA },
  { id: "R44", norma: "Pré-misturado a quente (PMQ)", descricao: "Controle deflectométrico obrigatório (Benkelman/FWD)", parametro: "controle_deflectometrico_pmq", operador: "booleano", valorBooleano: true, aplicaA: LAB_MISTURA },
] as const;

// ──────────────────────────────────────────────────────────────────────
// Consultas
// ──────────────────────────────────────────────────────────────────────

/**
 * Resolve a regra normativa cujo `parametro` casa com `ensaio.tipo`
 * (convenção: `tipo` do ensaio é o slug do parâmetro medido — ex.:
 * "penetracao_cap_polimero"). Restrita a `operador` numérico direto
 * (`min`/`max`/`faixa`) — `booleano` e `tolerancia` exigem inputs que o
 * registro de ensaio genérico (T-23) não carrega hoje (valor de
 * referência/projeto, flag booleana medida) e ficam fora do wiring
 * automático do CalcPopover para evitar falso "não conforme".
 */
export function getRegraNumericaPorParametro(
  parametro: string
): RegraNormativa | undefined {
  return REGRAS_R11_R44.find(
    (r) =>
      r.parametro === parametro &&
      (r.operador === "min" || r.operador === "max" || r.operador === "faixa")
  );
}

// ──────────────────────────────────────────────────────────────────────
// Motor de avaliação
// ──────────────────────────────────────────────────────────────────────

function formatValor(valor: number, unidade?: string): string {
  return unidade ? `${formatDecimal(valor)} ${unidade}` : formatDecimal(valor);
}

/**
 * Avalia um valor medido contra uma regra normativa.
 *
 * `valorReferencia` é obrigatório apenas para `operador: "tolerancia"`
 * (regras de desvio em relação a um alvo de projeto — ex.: R33/R38/R39).
 * Regras `booleano` esperam `valor` como 0/1 (1 = true).
 */
export function avaliaEnsaio(
  valor: number,
  regra: RegraNormativa,
  valorReferencia?: number
): AvaliaEnsaioResultado {
  const { operador, valMin, valMax, valTolerancia, valorBooleano, unidade, id, norma, parametro } = regra;

  if (operador === "booleano") {
    const bool = valor !== 0;
    const aprovado = bool === (valorBooleano ?? true);
    return {
      aprovado,
      margem: null,
      calculo: {
        value: bool ? "Sim" : "Não",
        formula: `${id}: exige ${parametro} = ${(valorBooleano ?? true) ? "Sim" : "Não"}`,
        vars: [{ label: regra.descricao, value: bool ? "Sim" : "Não" }],
        norm: norma,
      },
    };
  }

  if (operador === "tolerancia") {
    if (valTolerancia === undefined || valorReferencia === undefined) {
      return { aprovado: false, margem: null };
    }
    const delta = Math.abs(valor - valorReferencia);
    const margem = valTolerancia - delta;
    return {
      aprovado: margem >= 0,
      margem,
      calculo: {
        value: formatValor(delta, unidade),
        formula: `${id}: |valor − referência| ≤ ${formatValor(valTolerancia, unidade)}`,
        vars: [
          { label: "Valor medido", value: formatValor(valor, unidade) },
          { label: "Referência (projeto)", value: formatValor(valorReferencia, unidade) },
          { label: "Tolerância (norma)", value: formatValor(valTolerancia, unidade) },
        ],
        norm: norma,
      },
    };
  }

  let margem: number;
  let formula: string;
  if (operador === "min") {
    margem = valor - (valMin ?? -Infinity);
    formula = `${id}: valor ≥ ${formatValor(valMin ?? 0, unidade)}`;
  } else if (operador === "max") {
    margem = (valMax ?? Infinity) - valor;
    formula = `${id}: valor ≤ ${formatValor(valMax ?? 0, unidade)}`;
  } else {
    // faixa
    const distMin = valor - (valMin ?? -Infinity);
    const distMax = (valMax ?? Infinity) - valor;
    margem = Math.min(distMin, distMax);
    formula = `${id}: ${formatValor(valMin ?? 0, unidade)} ≤ valor ≤ ${formatValor(valMax ?? 0, unidade)}`;
  }

  return {
    aprovado: margem >= 0,
    margem,
    calculo: {
      value: formatValor(valor, unidade),
      formula,
      vars: [{ label: regra.descricao, value: formatValor(valor, unidade) }],
      norm: norma,
    },
  };
}
