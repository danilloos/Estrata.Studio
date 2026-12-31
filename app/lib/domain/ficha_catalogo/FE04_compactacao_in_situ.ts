/**
 * FE04 — Controle de compactação por frasco de areia (DNIT 458/2025-ME) — T-227 S3b.2.
 *
 * Spec: SPECS-Pavicycle.studio.md §FE04-Compactacao (F1–F5, §2); CONTRACT DECISÃO-57.
 *
 * Até 10 furos por ficha (`table_log_rows`, padrão FE18/FE21). Cálculo por furo:
 *   volume_furo = (frasco_antes − frasco_depois − massa_areia_funil) / dens_areia
 *   dens_umida  = solo_umido / volume_furo
 *   dens_seca   = dens_umida / (1 + umidade/100)           (umidade: DNIT 456/2025-ME)
 *   gc_pct      = dens_seca / dens_seca_max_ref × 100
 *   delta_w_pp  = umidade − umidade_otima_ref
 *   furo_status = GC ≥ gc_solo da camada E −abaixo ≤ Δw ≤ +acima (umidade_compactacao da camada)
 * Ficha: `fe04_status` = 1 só se todos os furos aprovados; furo incompleto ou ficha sem furo = null.
 * Limites por camada: `lim_gc_solo_<camada>_min_pct`, `lim_umid_comp_<camada>_{abaixo,acima}_pp`
 * (tipos `gc_solo` e `umidade_compactacao`, migration 0124).
 */

import type { FichaSpec, Formula } from "./_types";
import { comFaixas } from "./_faixas_campos";

const MAX_FUROS = 10;

/** Camadas da FE04, na ordem de DECISÃO-57 (SPECS §FE04-Compactacao F4). Fonte única: `lib/limite_aceite` importa daqui. */
export const FE04_CAMADAS = ["corpo_aterro", "camada_final", "subleito_reforco", "sub_base", "base"] as const;

/** Rótulo único das camadas (ficha, limites e admin). */
export const FE04_CAMADA_ROTULO: Record<(typeof FE04_CAMADAS)[number], string> = {
  corpo_aterro: "Corpo de aterro",
  camada_final: "Camada final de aterro",
  subleito_reforco: "Subleito / reforço do subleito",
  sub_base: "Sub-base",
  base: "Base",
};

/** Status do furo: o limite sai da camada da ficha (cadeia de ternários, camada desconhecida → null). */
const FURO_STATUS_EXPR = FE04_CAMADAS.reduceRight<string>(
  (resto, c) =>
    `camada == "${c}" ? ((gc_pct >= lim_gc_solo_${c}_min_pct && ` +
    `delta_w_pp >= 0 - lim_umid_comp_${c}_abaixo_pp && ` +
    `delta_w_pp <= lim_umid_comp_${c}_acima_pp) ? 1 : 0) : (${resto})`,
  "0 / 0" // sem literal null no _safe_eval: 0/0 → null
);

const STATUS_FUROS = Array.from({ length: MAX_FUROS }, (_, i) => `furos_${i + 1}_furo_status`);

// Contexto dos furos vem da projeção `furos_<n>_<coluna>` + `furos_n` (projectTableValues).
const FORMULAS: readonly Formula[] = [
  {
    id: "FE04_furos_total",
    output: "fe04_furos_total",
    label: "Furos lançados (quantidade)",
    formula_expr: "furos_n",
    vars: [{ campo: "furos_n", descricao: "Quantidade de furos lançados" }],
    norma: "DNIT 458/2025-ME",
  },
  {
    id: "FE04_furos_aprovados",
    output: "fe04_furos_aprovados",
    label: "Furos aprovados (quantidade)",
    formula_expr: `sum(${STATUS_FUROS.join(", ")})`,
    vars: [{ campo: "furos_<n>_furo_status", descricao: "Status de cada furo (1 aprovado, 0 reprovado)" }],
    norma: "DNIT 458/2025-ME",
  },
  {
    id: "FE04_status",
    output: "fe04_status",
    label: "Compactação dos furos (situação)",
    formula_expr:
      `(furos_n > 0 && sum(${STATUS_FUROS.map((s) => `${s} * 0 + 1`).join(", ")}) == furos_n) ` +
      // ponytail: o avaliador não tem literal `null` (vira NaN); `0 / 0` devolve
      // null por regra do _safe_eval (divisão por zero → null).
      "? (fe04_furos_aprovados == fe04_furos_total ? 1 : 0) : 0 / 0",
    vars: [
      { campo: "fe04_furos_total", descricao: "Quantidade de furos" },
      { campo: "fe04_furos_aprovados", descricao: "Furos aprovados" },
    ],
    norma: "DNIT 458/2025-ME",
    nota:
      "1 = todos os furos aprovados; 0 = algum reprovado. Vazio se não há furo ou se algum furo " +
      "está sem dado para o status.",
  },
];

export const FE04_COMPACTACAO_IN_SITU: FichaSpec = comFaixas({
  fe_code: "FE04",
  familia: "solos_agregados",
  titulo: "Controle de compactação — frasco de areia",
  norma_principal: "DNIT 458/2025-ME; DNIT 456/2025-ME (umidade)",
  descricao_brief:
    "Controle de compactação in situ pelo frasco de areia: até 10 furos por ficha, com volume, " +
    "densidade seca, grau de compactação (GC) e desvio de umidade por furo. O status segue os " +
    "limites configurados da camada (corpo de aterro, camada final, subleito/reforço, sub-base, base).",
  regras_r: [],
  atributos: [
    { name: "obra", label: "Obra", tipo: "text", required: true },
    { name: "data_coleta", label: "Data da coleta", tipo: "date", required: true },
    { name: "contrato", label: "Contrato", tipo: "text", required: false },
    { name: "executor", label: "Executor", tipo: "text", required: true, placeholder: "Nome do laboratorista" },
    {
      name: "camada",
      label: "Camada",
      tipo: "select",
      required: true,
      options: FE04_CAMADAS.map((c) => ({ value: c, label: FE04_CAMADA_ROTULO[c] })),
      tooltip:
        "Define os limites de GC mínimo e de umidade usados no status de cada furo " +
        "(tipos gc_solo e umidade_compactacao). Sem a camada, o status fica vazio.",
    },
    {
      name: "fe02_ref_id",
      label: "FE02 de referência (ID)",
      tipo: "text",
      required: false,
      // Gravado pelo seletor de FE02 do painel da grade (S3b.3); não vira célula.
      oculto: true,
      tooltip:
        "FE02 validada do mesmo material, de onde vêm a densidade seca máxima e a umidade ótima. " +
        "Sem FE02 ligada, digite os dois valores abaixo.",
    },
    {
      name: "dens_seca_max_ref",
      label: "Densidade seca máxima de referência (g/cm³)",
      tipo: "number",
      unidade: "g/cm³",
      required: true,
      min: 0.5,
      max: 4,
      decimals: 3,
      tooltip: "Densidade seca máxima do ensaio de compactação (FE02). Base do GC.",
    },
    {
      name: "umidade_otima_ref",
      label: "Umidade ótima de referência (%)",
      tipo: "number",
      unidade: "%",
      required: true,
      min: 0,
      max: 60,
      decimals: 1,
      tooltip: "Umidade ótima do ensaio de compactação (FE02). Base do desvio de umidade.",
    },
    {
      name: "dens_areia_g_cm3",
      label: "Densidade da areia (g/cm³)",
      tipo: "number",
      unidade: "g/cm³",
      required: true,
      min: 0.5,
      max: 3,
      decimals: 3,
      tooltip: "Densidade aparente da areia, da calibração do frasco (DNIT 458/2025-ME).",
    },
    {
      name: "massa_areia_funil_g",
      label: "Massa de areia no funil (g)",
      tipo: "number",
      unidade: "g",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip: "Massa de areia que preenche o funil e a base, da calibração (DNIT 458/2025-ME).",
    },
  ],
  resultado_bruto: [
    {
      name: "furos",
      label: "Furos (1 linha por furo)",
      tipo: "table_log_rows",
      required: true, // validar exige ao menos 1 registro preenchido (rascunho segue livre)
      tooltip: `Até ${MAX_FUROS} furos por ficha. A ficha só é aprovada se todos os furos forem aprovados.`,
      logRowsConfig: {
        maxLinhas: MAX_FUROS,
        colunas: [
          { name: "estaca", label: "Estaca", tipo: "text" },
          { name: "lado", label: "Lado / faixa", tipo: "text" },
          { name: "profundidade_cm", label: "Profundidade (cm)", tipo: "number", decimals: 1 },
          { name: "frasco_antes_g", label: "Frasco + areia, antes (g)", tipo: "number", decimals: 0 },
          { name: "frasco_depois_g", label: "Frasco + areia, depois (g)", tipo: "number", decimals: 0 },
          { name: "solo_umido_g", label: "Solo úmido do furo (g)", tipo: "number", decimals: 0 },
          {
            name: "umidade_pct",
            label: "Umidade (%)",
            tipo: "number",
            decimals: 1,
            tooltip: "Umidade do solo do furo, pela DNIT 456/2025-ME.",
          },
          {
            name: "volume_furo",
            label: "Volume do furo (cm³)",
            tipo: "number",
            decimals: 0,
            formula_tex: "V = \\frac{m_{antes} - m_{depois} - m_{funil}}{\\rho_{areia}}",
            formula_expr: "(frasco_antes_g - frasco_depois_g - massa_areia_funil_g) / dens_areia_g_cm3",
            norma: "DNIT 458/2025-ME",
          },
          {
            name: "dens_umida",
            label: "Densidade úmida (g/cm³)",
            tipo: "number",
            decimals: 3,
            formula_tex: "\\rho_u = \\frac{m_{solo}}{V}",
            formula_expr: "solo_umido_g / volume_furo",
            norma: "DNIT 458/2025-ME",
          },
          {
            name: "dens_seca",
            label: "Densidade seca (g/cm³)",
            tipo: "number",
            decimals: 3,
            formula_tex: "\\rho_s = \\frac{\\rho_u}{1 + w/100}",
            formula_expr: "dens_umida / (1 + umidade_pct / 100)",
            norma: "DNIT 458/2025-ME",
          },
          {
            name: "gc_pct",
            label: "GC (%)",
            tipo: "number",
            decimals: 1,
            formula_tex: "GC = \\frac{\\rho_s}{\\rho_{s,máx}} \\times 100",
            formula_expr: "dens_seca / dens_seca_max_ref * 100",
            norma: "DNIT 458/2025-ME",
          },
          {
            name: "delta_w_pp",
            label: "Δw (p.p.)",
            tipo: "number",
            decimals: 1,
            formula_tex: "\\Delta w = w - w_{ót}",
            formula_expr: "umidade_pct - umidade_otima_ref",
            norma: "DNIT 456/2025-ME",
          },
          {
            name: "furo_status",
            label: "Furo — status (limites da camada)",
            tipo: "number",
            decimals: 0,
            formula_expr: FURO_STATUS_EXPR,
            norma: "DNIT 458/2025-ME",
            nota:
              "1 = GC no mínimo da camada e Δw dentro da faixa da camada; 0 = reprovado. Sem dado " +
              "do furo, sem camada ou sem limite configurado, fica vazio.",
            tooltip:
              "1 = GC no mínimo da camada e desvio de umidade dentro da faixa da camada; 0 = reprovado.",
          },
        ],
      },
    },
  ],
  formulas: FORMULAS,
  outputs_principais: ["fe04_furos_total", "fe04_furos_aprovados", "fe04_status"],
});
