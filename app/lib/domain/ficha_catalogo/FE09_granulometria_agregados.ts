/**
 * FE09 — Análise granulométrica de agregados (T-232, RF017).
 *
 * Campos: cabeçalho, umidade higroscópica, amostra seca, resumo da granulometria, peneiramento, resumo dos
 * cálculos e gráfico (exemplo numérico com 2570,0 g de brita 3/4"). Método DNER-ME 083/98.
 *
 * Fórmulas (todas conferidas contra o exemplo numérico nos testes):
 *   água = (cápsula + úmido) − (cápsula + seco);  material seco = (cápsula + seco) − cápsula;
 *   umidade higroscópica h = água ÷ material seco × 100;
 *   amostra total seca = amostra total ÷ (1 + h/100); sem cápsula (agregado seco) h = 0;
 *   passando (g) = amostra seca − retido acumulado;  % passando = passando ÷ amostra seca × 100 (1 casa);
 *   resumo: pedregulho (> 4,8 mm) = 100 − %nº4; areia grossa = %nº4 − %nº10; areia média = %nº10 − %nº40;
 *   entre nº40 e nº200 = %nº40 − %nº200; passando nº200 = %nº200.
 *
 * Faixa de trabalho: mín/máx por peneira digitados na ficha (a curva do traço é da MISTURA, não do agregado;
 * ver SPECS §Curva-Projeto). Peneira com faixa e leitura recebe status; a ficha reprova se qualquer uma ficar
 * fora (Ruling do dono, 2026-12-02). CONFERIR: tolerância por peneira e origem da faixa por material.
 */
import type { Campo, FichaSpec, Formula } from "./_types";
import { comFaixas } from "./_faixas_campos";

/** Série fixa de peneiras (3" a nº 200), abertura em mm. `row` segue o código das demais tabelas de peneira. */
export const FE09_PENEIRAS = [
  { row: "3", mm: 76.2, rotulo: '3"' },
  { row: "2", mm: 50.8, rotulo: '2"' },
  { row: "1", mm: 25.4, rotulo: '1"' },
  { row: "3_4", mm: 19.1, rotulo: '3/4"' },
  { row: "1_2", mm: 12.7, rotulo: '1/2"' },
  { row: "3_8", mm: 9.5, rotulo: '3/8"' },
  { row: "1_4", mm: 6.4, rotulo: '1/4"' },
  { row: "4", mm: 4.8, rotulo: "nº 4" },
  { row: "8", mm: 2.4, rotulo: "nº 8" },
  { row: "10", mm: 2.0, rotulo: "nº 10" },
  { row: "16", mm: 1.2, rotulo: "nº 16" },
  { row: "30", mm: 0.6, rotulo: "nº 30" },
  { row: "40", mm: 0.42, rotulo: "nº 40" },
  { row: "50", mm: 0.3, rotulo: "nº 50" },
  { row: "80", mm: 0.18, rotulo: "nº 80" },
  { row: "100", mm: 0.15, rotulo: "nº 100" },
  { row: "200", mm: 0.075, rotulo: "nº 200" },
] as const;

const NORMA = "DNER-ME 083/98";

const f = (id: string, output: string, formula_expr: string, vars: Formula["vars"], nota?: string, formula_tex?: string): Formula => ({
  id: `FE09_${id}`,
  output,
  formula_expr,
  vars,
  norma: NORMA,
  ...(nota ? { nota } : {}),
  ...(formula_tex ? { formula_tex } : {}),
});

const FORMULAS_UMIDADE: readonly Formula[] = [
  f("hig_agua", "hig_agua_g", "cap_umido_g - cap_seco_g", [
    { campo: "cap_umido_g", descricao: "Cápsula + material úmido (g)" },
    { campo: "cap_seco_g", descricao: "Cápsula + material seco (g)" },
  ]),
  f("hig_seco", "hig_seco_g", "cap_seco_g - cap_g", [
    { campo: "cap_seco_g", descricao: "Cápsula + material seco (g)" },
    { campo: "cap_g", descricao: "Massa da cápsula (g)" },
  ]),
  f(
    "umidade",
    "umidade_higroscopica_pct",
    "hig_agua_g / hig_seco_g * 100",
    [
      { campo: "hig_agua_g", descricao: "Massa de água (g)" },
      { campo: "hig_seco_g", descricao: "Massa de material seco (g)" },
    ],
    "Umidade higroscópica = água ÷ material seco × 100.",
    "h = \\frac{M_a}{M_s} \\times 100"
  ),
  f(
    "umidade_ef",
    "umidade_efetiva_pct",
    "max(umidade_higroscopica_pct, 0)",
    [{ campo: "umidade_higroscopica_pct", descricao: "Umidade higroscópica (%)" }],
    "Umidade usada na correção: a higroscópica, ou 0 quando não há cápsula (max() do avaliador ignora o vazio)."
  ),
  f(
    "amostra_seca",
    "amostra_total_seca_g",
    "massa_amostra_g * 100 / (100 + umidade_efetiva_pct)",
    [
      { campo: "massa_amostra_g", descricao: "Amostra total (g)" },
      { campo: "umidade_efetiva_pct", descricao: "Umidade usada na correção (%)" },
    ],
    "Sem cápsula (agregado seco em estufa) a umidade fica vazia e a amostra total já é a seca.",
    "M_{seca} = \\frac{M_{total}}{1 + h/100}"
  ),
];

const FORMULAS_PENEIRAS: readonly Formula[] = FE09_PENEIRAS.flatMap(({ row, rotulo }) => [
  f(`pass_g_${row}`, `pn_pass_g_${row}`, `amostra_total_seca_g - pn_retido_g_${row}`, [
    { campo: "amostra_total_seca_g", descricao: "Amostra total seca (g)" },
    { campo: `pn_retido_g_${row}`, descricao: `Retido acumulado na ${rotulo} (g)` },
  ]),
  f(
    `pct_${row}`,
    `pn_pct_${row}`,
    `round(pn_pass_g_${row} / amostra_total_seca_g * 1000) / 10`,
    [
      { campo: `pn_pass_g_${row}`, descricao: `Passando na ${rotulo} (g)` },
      { campo: "amostra_total_seca_g", descricao: "Amostra total seca (g)" },
    ],
    "% passando com 1 casa decimal."
  ),
]);

const FORMULAS_RESUMO: readonly Formula[] = [
  f("res_pedregulho", "res_pedregulho_pct", "100 - pn_pct_4", [{ campo: "pn_pct_4", descricao: "% passando nº 4" }], "Pedregulho acima de 4,8 mm."),
  f("res_areia_grossa", "res_areia_grossa_pct", "pn_pct_4 - pn_pct_10", [
    { campo: "pn_pct_4", descricao: "% passando nº 4" },
    { campo: "pn_pct_10", descricao: "% passando nº 10" },
  ], "Areia grossa: 4,8 a 2,00 mm."),
  f("res_areia_media", "res_areia_media_pct", "pn_pct_10 - pn_pct_40", [
    { campo: "pn_pct_10", descricao: "% passando nº 10" },
    { campo: "pn_pct_40", descricao: "% passando nº 40" },
  ], "Areia média: 2,00 a 0,42 mm."),
  f("res_entre_40_200", "res_entre_40_200_pct", "pn_pct_40 - pn_pct_200", [
    { campo: "pn_pct_40", descricao: "% passando nº 40" },
    { campo: "pn_pct_200", descricao: "% passando nº 200" },
  ], "Retido entre a nº 40 e a nº 200."),
  f("res_entre_10_200", "res_entre_10_200_pct", "pn_pct_10 - pn_pct_200", [
    { campo: "pn_pct_10", descricao: "% passando nº 10" },
    { campo: "pn_pct_200", descricao: "% passando nº 200" },
  ], "Retido entre a nº 10 e a nº 200."),
  f("res_passando_200", "res_passando_200_pct", "pn_pct_200", [{ campo: "pn_pct_200", descricao: "% passando nº 200" }], "Passando na nº 200."),
];

/** Status por peneira: só avalia com leitura e faixa (mín e máx) preenchidas. */
const FORMULAS_FAIXA: readonly Formula[] = [
  ...FE09_PENEIRAS.map(({ row, rotulo }) =>
    f(
      `st_${row}`,
      `pn_st_${row}`,
      `pn_pct_${row} >= pn_fx_min_${row} && pn_pct_${row} <= pn_fx_max_${row} ? 1 : 0`,
      [
        { campo: `pn_pct_${row}`, descricao: `% passando na ${rotulo}` },
        { campo: `pn_fx_min_${row}`, descricao: `Faixa de trabalho, mínimo na ${rotulo} (%)` },
        { campo: `pn_fx_max_${row}`, descricao: `Faixa de trabalho, máximo na ${rotulo} (%)` },
      ],
      "1 = dentro da faixa de trabalho (limites incluídos); 0 = fora; vazio = sem faixa ou sem leitura."
    )
  ),
  f(
    "faixa_status",
    "faixa_status",
    `min(${FE09_PENEIRAS.map(({ row }) => `pn_st_${row}`).join(", ")})`,
    FE09_PENEIRAS.map(({ row, rotulo }) => ({ campo: `pn_st_${row}`, descricao: `Status na ${rotulo}` })),
    "A ficha reprova (0) se qualquer peneira avaliada ficar fora da faixa; sem nenhuma faixa preenchida não há status."
  ),
];

/** Rótulos legíveis das saídas principais (Excel e laudo PDF). */
const ROTULOS_SAIDAS: Readonly<Record<string, string>> = {
  amostra_total_seca_g: "Amostra total seca (g)",
  umidade_higroscopica_pct: "Umidade higroscópica (%)",
  res_pedregulho_pct: "Pedregulho acima de 4,8 mm (%)",
  res_areia_grossa_pct: "Areia grossa, 4,8 a 2,00 mm (%)",
  res_areia_media_pct: "Areia média, 2,00 a 0,42 mm (%)",
  res_entre_40_200_pct: "Retido entre a nº 40 e a nº 200 (%)",
  res_passando_200_pct: "Passando na nº 200 (%)",
  faixa_status: "Faixa de trabalho — situação",
};

const atributos: readonly Campo[] = [
  { name: "obra", label: "Obra", tipo: "text", required: true },
  { name: "data_coleta", label: "Data da coleta", tipo: "date", required: true },
  { name: "contrato", label: "Contrato", tipo: "text", required: false },
  { name: "executor", label: "Executor", tipo: "text", required: true, placeholder: "Nome do laboratorista / operador" },
  { name: "procedencia", label: "Procedência", tipo: "text", required: false, placeholder: "Ex.: Pedreira Embu / Itapeti" },
  { name: "material", label: "Material", tipo: "text", required: false, placeholder: "Ex.: Brita 3/4\"" },
  { name: "camada", label: "Camada", tipo: "text", required: false },
];

const num = (name: string, label: string, extra: Partial<Campo> = {}): Campo => ({
  name,
  label,
  tipo: "number",
  required: false,
  min: 0,
  decimals: 2,
  ...extra,
});

const resultado_bruto: readonly Campo[] = [
  num("massa_amostra_g", "Amostra total (g)", {
    required: true,
    unidade: "g",
    tooltip: "Massa total da amostra ensaiada. Se estava úmida, informe a umidade higroscópica abaixo; a seca é calculada.",
  }),
  num("cap_g", "Umidade higroscópica — massa da cápsula (g)", { unidade: "g", banda: "Umidade higroscópica" }),
  num("cap_umido_g", "Cápsula + material úmido (g)", { unidade: "g", banda: "Umidade higroscópica" }),
  num("cap_seco_g", "Cápsula + material seco (g)", { unidade: "g", banda: "Umidade higroscópica" }),
  {
    name: "pn_tabela",
    label: "Peneiramento — retido acumulado (g) e faixa de trabalho (%)",
    tipo: "table_replicates",
    required: true,
    tooltip:
      "Retido acumulado em gramas por peneira. Faixa de trabalho (mín/máx, % passando) é opcional: com ela a peneira ganha status e o gráfico mostra a faixa.",
    tooltip_long:
      "DNER-ME 083/98: peneirar a amostra seca em estufa e registrar o retido acumulado em cada peneira. " +
      "Peneira sem leitura fica vazia (não é zero); as peneiras acima do material retido valem 0 g.",
    tableConfig: {
      cols: ["retido_g", "fx_min", "fx_max"],
      rows: FE09_PENEIRAS.map((p) => p.row),
      aliasPrefix: "pn",
      semMedia: true,
      rowLabels: Object.fromEntries(FE09_PENEIRAS.map((p) => [p.row, `${p.rotulo} (${p.mm.toLocaleString("pt-BR")} mm)`])),
      colLabels: { retido_g: "Retido acum. (g)", fx_min: "Faixa mín. (%)", fx_max: "Faixa máx. (%)" },
    },
  },
  { name: "observacoes", label: "Observações", tipo: "text", required: false },
];

export const FE09_GRANULOMETRIA_AGREGADOS: FichaSpec = comFaixas({
  fe_code: "FE09",
  familia: "solos_agregados",
  titulo: "Análise Granulométrica de Agregados",
  norma_principal: "DNER-ME 083/98",
  descricao_brief:
    "Peneiramento de agregado: umidade higroscópica, amostra seca, % passando por peneira, resumo por fração e " +
    "gráfico com a faixa de trabalho.",
  regras_r: [],
  atributos,
  resultado_bruto,
  formulas: [...FORMULAS_UMIDADE, ...FORMULAS_PENEIRAS, ...FORMULAS_RESUMO, ...FORMULAS_FAIXA].map((fx) =>
    ROTULOS_SAIDAS[fx.output] ? { ...fx, label: ROTULOS_SAIDAS[fx.output] } : fx
  ),
  outputs_principais: [
    "amostra_total_seca_g",
    "umidade_higroscopica_pct",
    "res_pedregulho_pct",
    "res_areia_grossa_pct",
    "res_areia_media_pct",
    "res_entre_40_200_pct",
    "res_passando_200_pct",
    "faixa_status",
  ],
});

export interface PontoGranulometria {
  /** Abertura da peneira (mm), eixo X em escala logarítmica. */
  mm: number;
  rotulo: string;
  /** % passando (eixo Y). */
  passante: number;
  /** Faixa de trabalho na peneira; null onde não foi preenchida. */
  min: number | null;
  max: number | null;
}

const numOuNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * Pontos do gráfico "Distribuição granulométrica" a partir do cálculo e do bruto da ficha. Só peneira com
 * leitura vira ponto, da maior para a menor abertura; a faixa vem dos mín/máx digitados na tabela.
 */
export function pontosGranulometria(
  resultadoCalc: Readonly<Record<string, unknown>>,
  bruto: Readonly<Record<string, unknown>>
): PontoGranulometria[] {
  const tabela = (bruto.pn_tabela ?? {}) as { values?: Record<string, Record<string, unknown> | undefined> };
  const fxMin = tabela.values?.fx_min ?? {};
  const fxMax = tabela.values?.fx_max ?? {};
  const out: PontoGranulometria[] = [];
  for (const { row, mm, rotulo } of FE09_PENEIRAS) {
    const passante = numOuNull(resultadoCalc[`pn_pct_${row}`]);
    if (passante === null) continue;
    out.push({ mm, rotulo, passante, min: numOuNull(fxMin[row]), max: numOuNull(fxMax[row]) });
  }
  return out;
}
