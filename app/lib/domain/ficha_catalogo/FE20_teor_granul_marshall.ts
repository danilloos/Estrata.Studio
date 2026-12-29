/**
 * FE20 — Teor de Ligante, Granulometria e Marshall (T-40.NN.3).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §5.3
 *
 * Controle completo de mistura asfáltica combinando 3 ensaios num único
 * `FichaSpec` (única FE Wave 1 que usa `variantes[]`):
 *   - **Teor de Ligante** (DNIT 158/2011-ME extração/Rotarex + ASTM D6307 ignição/Mufla)
 *   - **Granulometria residual** (12 peneiras 1" a nº 200, DNIT 031/2024-ES Tab. 1)
 *   - **Marshall** (estabilidade + fluxo + densidade bulk + volumetria)
 *
 * Cross-ref com **FE34 (Rice Gmm)**: FE20 recebe `rice_gmm` como input
 * (usuário digita ou futuro motor cross-FE populaciona via FK lote).
 *
 * Faz parte do Wave 1 (7 FEs críticos). Família `misturas_asfalticas`,
 * etapa `laboratorio`. Regras R1+R3+R4+R5+R7.
 *
 * Normas principais (vigentes, T-182 — 2026-10):
 *   - DNIT 158/2011-ME ou ASTM D6307 — teor de ligante (extração ou ignição)
 *   - DNIT 412/2025-ME   — granulometria do agregado extraído
 *   - DNIT 447/2024-ME   — Marshall (estabilidade corrigida e fluência)
 *   - DNIT 428/2022-ME   — Gmb por pesagem hidrostática
 *   - DNIT 427/2020-ME   — Gmm (Rice, via input `rice_gmm` da FE34)
 *   - DNIT 449/2024-PRO  — volumetria (Vv, VAM, RBV, F/A)
 *   - DNIT 031/2024-ES   — requisitos (Tab. 1, 4 e 5; §7.2–7.3)
 *   Citações anteriores: DNER-ME 053/94, ASTM D2041,
 *   ASTM D1559/D2726, Asphalt Institute MS-2.
 *
 * **141 fórmulas** (spec §5.3 declara "85+" mas não detalha todas;
 * 4 seguem `[DEDUZIDA]` aguardando confirmação normativa do engenheiro de
 * pavimentação — ver `SPECS-Pavicycle.studio.md §Qualidade-Formulas`; os 10 scores/
 * índices internos que não citavam norma foram documentados explicitamente
 * como indicador interno — ver `nota` de cada um, sem a tag `[DEDUZIDA]`):
 *
 *   Aba Teor de Ligante (10):
 *     #1 tl_teor_bruto          = MUFLA ? (m14-m16)/m14*100 - agua - filer
 *                                   : ROTAREX ? (m14-m16)/m14*100*fator (vazio = 1)
 *                                   : (m14-m16)/m14*100  (SOXHLET, sem fator)
 *     #2 tl_teor_corrigido      = teor_bruto - m20
 *     #3 tl_delta_projeto       = teor_corrigido - teor_projeto
 *     #4 tl_status_contrato     = abs(delta) <= 0.5 ? 1 : 0  (R7)
 *     #5 tl_teor_classificacao  = 4<=teor<=7 ? 1 : 0  [DEDUZIDA]
 *     ... (+5 estatísticas)
 *
 *   Aba Granulometria (54 gr_* + 5 declaradas no bloco: vol_gse/pba/pbe,
 *   F/A e seu status = 59) — T-187, SPECS §Qualidade-Formulas-R3 §6:
 *     gr_passando_{peneira} = 100 - gr_peneira_{peneira}  (12 peneiras da
 *       DNIT 031/2024-ES Tab. 1; 5/8", nº 10, 40 e 80 saíram)
 *     gr_proj_passando_{peneira} = 100 - gr_proj_{peneira}  (curva de projeto)
 *     gr_ft_min/_max_{peneira} = projeto ∓ Tab. 3 limitado pela faixa da
 *       Tab. 1 escolhida em faixa_granulometrica (24)
 *     gr_passante_max/_min/_range  (estatísticas)
 *     gr_pct_material_fino = gr_passando_200
 *     gr_pct_agregado_graudo = 100 - gr_passando_4
 *     gr_status_faixa = mistura dentro da faixa de trabalho nas 12 peneiras
 *       (§7.2.3; política do cliente, asfalto 06)
 *     #8a vol_gse/vol_pba/vol_pbe (DNIT 449/2024-PRO Eq. 3–5, T-187) e
 *     #8b F/A = P200 / Pbe (Eq. 6) — declaradas após gr_passando_200
 *
 *   Aba Marshall (33 = 31 ms_* + rt_media/rt_status):
 *     #26-28 ms_cp{i}_densidade_bulk = massa_ar / (massa_ar - massa_submersa)
 *                                   [DEDUZIDA — deslocamento água]
 *     #29-37 ms_estabilidade/_media/_min/_max/_range/_desvio_pct  (estatísticas)
 *     #38-43 ms_fluxo/_media/_min/_max/_range + ms_densidade_bulk_stats
 *     #44-45 ms_status_estabilidade (R7 9kN) + ms_status_fluxo (2-4mm)
 *     T-187: ms_cp{n}_absorcao_pct + ms_absorcao_status (DNIT 428 §6.1.4),
 *     ms_cp{n}_estabilidade_corrigida = f × E (DNIT 447 §7 Eq. 1; média/mín/
 *     máx leem E'), ms_cp{n}_espessura_status (63,5 ± 2,5 mm) e
 *     ms_status_gmb_grupo (± 0,020, DNIT 447 §5 f). Alerta Vv ≥ 10 % como
 *     validação do rice_gmm (DNIT 428 §6.3).
 *
 *   Aba Rice + Volumetria (15):
 *     #46-47 rice_densidade_maxima_kgm3 + rice_faixa_gmm_valida
 *     #48 vol_vv = (Gmm - Gmb) / Gmm * 100  (R1 vazios)
 *     #49 vol_vam = 100 - (Gmb / 2.650) * 100  [DEDUZIDA — Gss default]
 *     #50 vol_pbf = (VAM - Vv) / VAM * 100
 *     #51 vol_grau_compactacao = Gmb / Gmb_projeto * 100  (R4 GC do CP, T-187)
 *     #52-58 status various + classificação
 *
 *   Aba ISC estatísticas + classificação (24):
 *     #59-64 isc_*_classificacao (5 + teor)
 *     #65 isc_status_contrato_global (R1+R3+R4+R7 combined)
 *     #66 isc_valida_global (sanity)
 *     #67 isc_indice_qualidade (0-6)  (indicador interno)
 *     ... (+18 estatísticas auxiliares)
 *
 * **4 variantes** de faixa granulométrica — as faixas da DNIT 031/2024-ES
 * Tab. 1: `a_25`, `b_19`, `c_12_5`, `d_9_5` (cada uma fixa
 * `faixa_granulometrica` numa opção). Fórmulas compartilhadas entre variantes:
 * a faixa entra nos limites da faixa de trabalho por ternário sobre o select.
 * Ruling R3-4 (T-187): as 10 variantes da spec §5.3 (25 mm IA, B DNIT, EGL
 * 16-19, IV-B IA, D DER-SP, Caltrans B/D, 4 HMA, EGL 9,5, PMQ) saíram; voltam
 * como variante quando um tenant pedir — DER-SP/Caltrans/PMQ não estão no
 * política do cliente.
 *
 * Implementação: single flat `FichaSpec` com naming convention
 * (`tl_*`, `gr_*`, `ms_*`, `rice_*`, `vol_*`, `isc_*`). Mesmo padrão
 * FE02 — `variantes` em `_types.ts` é reservado para este caso.
 *
 * **Nota técnica:** ~12 fórmulas deduzidas não substituem revisão por
 * engenheiro de pavimentos. Hipóteses documentadas em cada `nota`.
 */

import type { CampoOption, FichaSpec, Formula } from "./_types";
import { comFaixas } from "./_faixas_campos";
import { ATRIBUTOS_GMM } from "./_gmm";

// ----------------------------------------------------------------------------
// Série de peneiras, faixas e tolerâncias da DNIT 031/2024-ES (Tab. 1 e Tab. 3)
// — SPECS §Qualidade-Formulas-R3 §6
// ----------------------------------------------------------------------------

/**
 * Peneiras da DNIT 031/2024-ES Tab. 1 (código de row normalizado: `3_4` = 3/4",
 * `200` = nº 200). A 1 ½" fica de fora: só a faixa A-25 a usa, com 100 %.
 */
export const SERIE_031 = [
  "1", "3_4", "1_2", "3_8", "1_4", "4", "8", "16", "30", "50", "100", "200",
] as const;
export type Peneira031 = (typeof SERIE_031)[number];

export const ROTULO_031: Readonly<Record<Peneira031, string>> = {
  "1": '1"',
  "3_4": '3/4"',
  "1_2": '1/2"',
  "3_8": '3/8"',
  "1_4": '1/4"',
  "4": "nº 4",
  "8": "nº 8",
  "16": "nº 16",
  "30": "nº 30",
  "50": "nº 50",
  "100": "nº 100",
  "200": "nº 200",
};

/** Tolerância da faixa de trabalho em p.p. (DNIT 031/2024-ES Tab. 3). */
export const TOLERANCIA_031: Readonly<Record<Peneira031, number>> = {
  "1": 7, "3_4": 7, "1_2": 7, "3_8": 7, "1_4": 7,
  "4": 5, "8": 5, "16": 5, "30": 5,
  "50": 4, "100": 3, "200": 2,
};

type Faixa031 = "A_25" | "B_19" | "C_12_5" | "D_9_5";

/**
 * % passante [mín, máx] por peneira (DNIT 031/2024-ES Tab. 1). Onde a tabela
 * traz "-" (peneira acima do TNM), vale 100/100.
 */
const FAIXAS_031: Readonly<
  Record<Faixa031, Readonly<Record<Peneira031, readonly [number, number]>>>
> = {
  A_25: {
    "1": [90, 100], "3_4": [75, 89], "1_2": [58, 78], "3_8": [48, 71],
    "1_4": [35, 61], "4": [29, 55], "8": [19, 45], "16": [13, 36],
    "30": [9, 28], "50": [5, 21], "100": [2, 14], "200": [1, 7],
  },
  B_19: {
    "1": [100, 100], "3_4": [90, 100], "1_2": [70, 89], "3_8": [55, 82],
    "1_4": [42, 70], "4": [35, 63], "8": [23, 49], "16": [16, 37],
    "30": [10, 28], "50": [6, 20], "100": [4, 13], "200": [2, 8],
  },
  C_12_5: {
    "1": [100, 100], "3_4": [100, 100], "1_2": [90, 100], "3_8": [73, 89],
    "1_4": [53, 78], "4": [44, 72], "8": [28, 58], "16": [17, 45],
    "30": [11, 35], "50": [6, 25], "100": [3, 17], "200": [2, 10],
  },
  D_9_5: {
    "1": [100, 100], "3_4": [100, 100], "1_2": [100, 100], "3_8": [90, 100],
    "1_4": [65, 89], "4": [53, 83], "8": [32, 67], "16": [20, 52],
    "30": [13, 40], "50": [8, 29], "100": [4, 19], "200": [2, 10],
  },
};

/** Opções do select `faixa_granulometrica` (uma por faixa da Tab. 1). */
const FAIXA_OPCOES: readonly CampoOption[] = [
  { value: "A_25", label: "Faixa A-25", tooltip: "DNIT 031/2024-ES Tab. 1 — TNM 25 mm" },
  { value: "B_19", label: "Faixa B-19", tooltip: "DNIT 031/2024-ES Tab. 1 — TNM 19 mm" },
  { value: "C_12_5", label: "Faixa C-12,5", tooltip: "DNIT 031/2024-ES Tab. 1 — TNM 12,5 mm" },
  { value: "D_9_5", label: "Faixa D-9,5", tooltip: "DNIT 031/2024-ES Tab. 1 — TNM 9,5 mm" },
];

/**
 * TMN (mm) da faixa, igual ao número do nome (A-25 → 25 mm). É o valor do
 * select `tmn_mm`, que o gate `vol_status_vam` compara como número.
 */
const TMN_DA_FAIXA: Readonly<Record<Faixa031, string>> = {
  A_25: "25",
  B_19: "19",
  C_12_5: "12.5",
  D_9_5: "9.5",
};

/** Opção do select `tmn_mm` por faixa (ordem A, B, C, D = 25 → 9,5 mm). */
const TMN_OPCOES: Readonly<Record<Faixa031, CampoOption>> = {
  A_25: { value: "25", label: "25 mm" },
  B_19: { value: "19", label: "19 mm" },
  C_12_5: { value: "12.5", label: "12,5 mm" },
  D_9_5: { value: "9.5", label: "9,5 mm" },
};

/**
 * Limite da faixa escolhida para uma peneira, como cadeia de ternários sobre
 * `faixa_granulometrica`. Faixa ausente ou fora das 4 cai em
 * `faixa_sem_limite` (variável inexistente → null): o status não finge
 * aprovação sem faixa.
 */
function limiteDaFaixa(row: Peneira031, lado: 0 | 1): string {
  return (Object.keys(FAIXAS_031) as Faixa031[]).reduceRight(
    (resto, faixa) =>
      `(faixa_granulometrica == "${faixa}" ? ${FAIXAS_031[faixa][row][lado]} : ${resto})`,
    "faixa_sem_limite"
  );
}

/** % passante da mistura por peneira: 100 − % retida acumulada. */
const FORMULAS_GR_PASSANDO: readonly Formula[] = SERIE_031.map((row) => ({
  id: `FE20_gr_passando_${row}`,
  output: `gr_passando_${row}`,
  ...(row === "1" ? { formula_tex: "100 - \\text{retida}_{p}" } : {}),
  formula_expr: `100 - gr_peneira_${row}`,
  vars: [{ campo: `gr_peneira_${row}`, descricao: `% retida acumulada ${ROTULO_031[row]}` }],
  norma: "DNIT 412/2025-ME §8",
  nota:
    "Substitui DNER-ME 053/94 (norma anterior). % passante = 100 − % " +
    "retida acumulada (aproximação 0,1 %; relatório ao inteiro, §8 d; nº 200 com " +
    "0,1 % quando < 10 %). Série da DNIT 031/2024-ES Tab. 1 desde 2026-10 " +
    "(T-187) — antes: 5/8\", 1/2\", 3/8\", nº 4, 10, 40, 80, 100 e 200.",
}));

/**
 * Curva de projeto em % passante (`gr_proj_{row}` é % retida acumulada: o
 * GradeTable9Peneiras e o schema zod só editam retida — a tabela mostra o
 * passante calculado ao lado) e a faixa de trabalho = projeto ± Tab. 3, sem
 * extrapolar a faixa da Tab. 1.
 *
 * `max()`/`min()` do avaliador ignoram nulos — por isso o ternário: sem
 * curva de projeto ou sem faixa, o limite sai null em vez da própria faixa.
 */
const FORMULAS_GR_FAIXA_TRABALHO: readonly Formula[] = [
  ...SERIE_031.map((row) => ({
    id: `FE20_gr_proj_passando_${row}`,
    output: `gr_proj_passando_${row}`,
    formula_expr: `100 - gr_proj_${row}`,
    vars: [
      { campo: `gr_proj_${row}`, descricao: `% retida acumulada de projeto ${ROTULO_031[row]}` },
    ],
    norma: "DNIT 031/2024-ES §5.2",
    nota:
      "% passante da curva de projeto (dosagem) = 100 − % retida acumulada de " +
      "projeto. Novo em 2026-10 (T-187).",
  })),
  ...SERIE_031.flatMap((row) => {
    const tol = TOLERANCIA_031[row];
    const limTol = `lim_gr_ft_tol_${row}`;
    const proj = `gr_proj_passando_${row}`;
    const fMin = limiteDaFaixa(row, 0);
    const fMax = limiteDaFaixa(row, 1);
    const vars = [
      { campo: proj, descricao: `% passante de projeto ${ROTULO_031[row]}` },
      { campo: "faixa_granulometrica", descricao: "Faixa da DNIT 031/2024-ES Tab. 1" },
      { campo: limTol, descricao: `Tolerância da faixa de trabalho em ${ROTULO_031[row]} (limite_aceite; default ${tol} p.p.)` },
    ];
    const norma =
      "DNIT 031/2024-ES §5.2, Tab. 3 e Anexo B (a faixa de trabalho não extrapola a faixa)";
    return [
      {
        id: `FE20_gr_ft_min_${row}`,
        output: `gr_ft_min_${row}`,
        formula_tex: `\\max(P_{proj} - T_{${row}},\\ F_{min})`,
        formula_expr: `${proj} - ${limTol} >= ${fMin} ? ${proj} - ${limTol} : ${fMin}`,
        vars,
        norma,
        nota:
          `Piso da faixa de trabalho na peneira ${ROTULO_031[row]}: projeto − tolerância ` +
          `(${limTol}, default ${tol} p.p., Tab. 3), sem ficar abaixo do mínimo da faixa (Tab. 1). Novo em ` +
          "2026-10 (T-187).",
      },
      {
        id: `FE20_gr_ft_max_${row}`,
        output: `gr_ft_max_${row}`,
        formula_tex: `\\min(P_{proj} + T_{${row}},\\ F_{max})`,
        formula_expr: `${proj} + ${limTol} <= ${fMax} ? ${proj} + ${limTol} : ${fMax}`,
        vars,
        norma,
        nota:
          `Teto da faixa de trabalho na peneira ${ROTULO_031[row]}: projeto + tolerância ` +
          `(${limTol}, default ${tol} p.p., Tab. 3), sem passar do máximo da faixa (Tab. 1). Novo em ` +
          "2026-10 (T-187).",
      },
    ];
  }),
];

// ----------------------------------------------------------------------------
// Variantes: as 4 faixas da DNIT 031/2024-ES Tab. 1 (Ruling R3-4)
// ----------------------------------------------------------------------------

/**
 * Cada variante fixa `faixa_granulometrica` numa única opção. A resolução é
 * feita por `getSpec(fe_code, variante)` em `_helpers.ts` (merge field-level
 * por nome).
 *
 * Ruling R3-4 (T-187): as 10 variantes antigas (25 mm IA, B DNIT, EGL 16-19,
 * IV-B IA, D DER-SP, Caltrans B/D, 4 HMA, EGL 9,5, PMQ) saíram — DER-SP,
 * Caltrans e PMQ não estão na política do cliente. Voltam como variante
 * quando um tenant pedir.
 */
const FE20_VARIANTES: FichaSpec["variantes"] = FAIXA_OPCOES.map((opcao, i) => ({
  code: opcao.value.toLowerCase(),
  label: i === 0 ? `${opcao.label} (DNIT 031/2024-ES)` : opcao.label,
  overrides: {
    atributos: [
      {
        name: "faixa_granulometrica",
        label: "Faixa granulométrica",
        tipo: "select",
        required: true,
        default: opcao.value,
        options: [opcao],
        tooltip: `${opcao.label} — ${opcao.tooltip}.`,
      },
      // A2: o TMN é o da própria faixa. Fixá-lo aqui impede o gate VAM de
      // usar o mínimo de outro TMN (ex.: B-19 com o default de 12,5 mm).
      {
        name: "tmn_mm",
        label: "TMN — tamanho máximo nominal (mm)",
        tipo: "select",
        required: true,
        default: TMN_DA_FAIXA[opcao.value as Faixa031],
        options: [TMN_OPCOES[opcao.value as Faixa031]],
        tooltip: `TMN da ${opcao.label} (DNIT 031/2024-ES Tab. 1); fixado pela faixa.`,
      },
    ],
  },
}));

// ----------------------------------------------------------------------------
// Alerta Vv ≥ 10 % (DNIT 428/2022-ME §6.3) — SPECS §Qualidade-Formulas-R3 §5
// ----------------------------------------------------------------------------

/**
 * Vv do grupo de CPs (%) a partir das massas da tabela Marshall.
 *
 * `validar()` recebe os inputs (+ aliases projetados das tabelas), não os
 * outputs de `calcular()` — por isso recalcula Gmb = A/(C − B) por CP (DNIT
 * 428/2022-ME Eq. 6, mesma expressão de `ms_cp{n}_densidade_bulk`) em vez de
 * ler `vol_vv`. `null` quando falta Gmm ou alguma massa: nada a alertar.
 */
function vvDosCps(
  gmm: unknown,
  valores: Readonly<Record<string, unknown>>
): number | null {
  if (typeof gmm !== "number" || gmm <= 0) return null;
  const gmbs = ["cp1", "cp2", "cp3"].map((cp) => {
    const a = valores[`ms_${cp}_massa_ar`];
    const b = valores[`ms_${cp}_massa_submersa`];
    const c = valores[`ms_${cp}_massa_ssd`];
    if (typeof a !== "number" || typeof b !== "number" || typeof c !== "number") {
      return null;
    }
    return c > b ? a / (c - b) : null;
  });
  if (gmbs.some((g) => g === null)) return null;
  const gmb = (gmbs as number[]).reduce((soma, g) => soma + g, 0) / gmbs.length;
  return ((gmm - gmb) / gmm) * 100;
}

// ----------------------------------------------------------------------------
// Catálogo FE20 — const única exportada
// ----------------------------------------------------------------------------

export const FE20_TEOR_GRANUL_MARSHALL: FichaSpec = comFaixas({
  fe_code: "FE20",
  familia: "misturas_asfalticas",
  titulo: "Teor de Ligante, Granulometria e Marshall",
  norma_principal:
    "DNIT 158/2011-ME ou ASTM D6307 (teor) + DNIT 412/2025-ME + DNIT 447/2024-ME + DNIT 428/2022-ME + DNIT 449/2024-PRO + DNIT 031/2024-ES",
  descricao_brief:
    "Controle completo de mistura asfáltica — teor de ligante (Mufla/Rotarex), " +
    "granulometria residual (12 peneiras, faixa de trabalho), parâmetros Marshall " +
    "(estabilidade, fluxo, densidade bulk) e volumetria (Vv, VAM, PBF). 4 faixas " +
    "granulométricas da DNIT 031/2024-ES via variantes.",
  regras_r: ["R1", "R3", "R4", "R5", "R7"],
  atributos: [
    {
      name: "usina",
      label: "Usina",
      tipo: "text",
      required: true,
      tooltip: "Usina de asfalto produtora do lote.",
      placeholder: "Usina ABC",
    },
    {
      name: "placa",
      label: "Placa do Veículo",
      tipo: "text",
      tooltip: "Placa do caminhão-basculante que entregou o lote.",
      placeholder: "ABC-1234",
    },
    {
      name: "ligante",
      label: "Ligante",
      tipo: "select",
      required: true,
      options: [
        { value: "CAP-50/70", label: "CAP 50/70" },
        { value: "CAP-30/45", label: "CAP 30/45" },
        { value: "CAP-POL-60-85", label: "CAP Polímero 60/85" },
      ],
      tooltip: "Tipo de ligante — vincula ao módulo Ligantes.",
    },
    {
      name: "metodo_teor",
      label: "Método Teor de Ligante",
      tipo: "select",
      required: true,
      default: "SOXHLET",
      options: [
        {
          value: "SOXHLET",
          label: "Soxhlet (DNIT 158/2011-ME)",
          tooltip:
            "DNIT 158/2011-ME — extração por solvente no extrator Soxhlet (T-187: método padrão)",
        },
        {
          value: "MUFLA",
          label: "Mufla (ignição)",
          tooltip:
            "ASTM D6307 — ignição (aceita pela DNIT 031/2024-ES §7.2.2 e política do cliente, asfalto 06; extrator calibrado por traço)",
        },
        {
          value: "ROTAREX",
          label: "Rotarex (extração)",
          tooltip: "fichas antigas / DNER-ME 053/94",
        },
      ],
      tooltip:
        "Define a fórmula do teor. Mufla usa queima; Soxhlet e Rotarex usam " +
        "solvente (fator só para ROTAREX).",
    },
    {
      name: "faixa_granulometrica",
      label: "Faixa granulométrica",
      tipo: "select",
      default: "B_19",
      options: FAIXA_OPCOES,
      tooltip:
        "Faixa da DNIT 031/2024-ES Tab. 1 que limita a faixa de trabalho. A " +
        "variante fixa uma das 4.",
    },
    {
      name: "teor_projeto",
      label: "Teor de projeto (%)",
      tipo: "number",
      required: true,
      default: 5,
      min: 0,
      max: 10,
      decimals: 2,
      tooltip: "Teor de ligante de referência da dosagem (projeto de mistura).",
    },
    {
      name: "temperatura_ensaio",
      label: "Temperatura de Ensaio (°C)",
      tipo: "number",
      required: true,
      default: 60,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip: "Marshall: (60 ± 1) °C (DNIT 447/2024-ME §6 c).",
    },
    {
      name: "camada",
      label: "Camada da mistura",
      tipo: "select",
      required: true,
      default: "rolamento",
      options: [
        { value: "rolamento", label: "Rolamento (capa)" },
        { value: "binder", label: "Binder (intermediária)" },
      ],
      tooltip:
        "DNIT 031/2024-ES Tab. 4: Vv 3 a 5 % e RBV 65 a 75 %, sem distinção de " +
        "camada. Faixa diferente (ex.: binder 4–6 %) só vale se o projeto da obra a fixar " +
        "(limite de aceite configurável).",
    },
    {
      name: "tmn_mm",
      label: "TMN — tamanho máximo nominal (mm)",
      tipo: "select",
      required: true,
      // A2: default casa com o default de `faixa_granulometrica` (B-19 → 19).
      default: TMN_DA_FAIXA.B_19,
      options: Object.values(TMN_OPCOES).reverse(),
      tooltip:
        "DNIT 031/2024-ES Tab. 5 — VAM mínimo para Vv 3/4/5 %: 9,5 mm 14/15/16; " +
        "12,5 mm 13/14/15; 19 mm 12/13/14; 25 mm 11/12/13 (interpolar Vv não " +
        "inteiro).",
    },
    ...ATRIBUTOS_GMM,
  ],
  resultado_bruto: [
    // === Teor de Ligante (6 inputs) ===
    {
      name: "tl_m14",
      label: "Massa total úmida — m14 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50000,
      decimals: 1,
      tooltip:
        "Massa da amostra antes da queima ou extração. Na extração (DNIT " +
        "158/2011-ME §3.2 b) a amostra é seca a 110 °C até massa constante antes do " +
        "ensaio.",
    },
    {
      name: "tl_m16",
      label: "Massa seca pós-processo — m16 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50000,
      decimals: 1,
      tooltip:
        "Massa do agregado seco após queima (Mufla) ou extração (Rotarex).",
    },
    {
      name: "tl_agua",
      label: "Teor de umidade (%)",
      tipo: "number",
      required: true,
      default: 0,
      min: 0,
      max: 20,
      decimals: 2,
      tooltip: "Teor de umidade da amostra (%) — correção Mufla.",
    },
    {
      name: "tl_filer",
      label: "Teor de fíler (%)",
      tipo: "number",
      required: true,
      default: 0,
      min: 0,
      max: 15,
      decimals: 2,
      tooltip: "Teor de fíler (passante #200) determinado em ensaio separado.",
    },
    {
      name: "tl_m20",
      label: "Correção do teor — m20 (p.p.)",
      tipo: "number",
      required: false,
      default: 0,
      min: -5,
      max: 5,
      decimals: 2,
      tooltip:
        "Correção em pontos percentuais de teor (ex.: umidade da amostra em %, " +
        "quando a amostra não foi seca antes do ensaio). Não é massa em gramas.",
    },
    {
      name: "tl_fator_corr_rotarex",
      label: "Fator correção Rotarex",
      tipo: "number",
      required: false,
      default: 1,
      min: 0.8,
      max: 1.2,
      decimals: 3,
      tooltip:
        "Fator de correção por perda de finos — só para ROTAREX (Soxhlet e Mufla " +
        "ignoram). Vazio = 1,000.",
    },
    // === Granulometria (T-40.B Phase 2a: table_9peneiras) ===
    // Antes: 9 campos flat gr_peneira_*. Agora: 1 campo table_9peneiras com
    // tableConfig.aliasPrefix="gr_peneira" — projection layer em _helpers.ts
    // restaura os aliases gr_peneira_{row} transparentemente para as fórmulas.
    // Rows = série da DNIT 031/2024-ES Tab. 1 (12 peneiras 1" a nº 200, T-187 —
    // antes: 9 peneiras 5/8" a #200 da spec §5.3).
    {
      name: "gr_tabela",
      label: "Granulometria residual — 12 peneiras",
      tipo: "table_9peneiras",
      required: true,
      tooltip:
        "Série da DNIT 031/2024-ES Tab. 1 (1\" a nº 200). % retida acumulada por peneira.",
      tooltip_long:
        "DNIT 412/2025-ME (granulometria do agregado extraído, DNIT 031/2024-ES " +
        "§7.2.3). Série da DNIT 031/2024-ES Tab. 1 sem a 1 ½\" (só a faixa A-25 a " +
        "usa, com 100 %). ASTM D6913 é método de solos, não se aplica.",
      tableConfig: {
        rows: SERIE_031,
        aliasPrefix: "gr_peneira",
      },
    },
    // Curva de projeto (T-187, SPECS §Qualidade-Formulas-R3 §6). O
    // GradeTable9Peneiras e o schema zod só editam "retida acumulada" (sem
    // sourceField próprio): gr_proj_{row} é a % retida acumulada de projeto e
    // gr_proj_passando_{row} = 100 − gr_proj_{row} sai como output.
    {
      name: "gr_projeto",
      label: "Curva de projeto — % retida acumulada por peneira",
      tipo: "table_9peneiras",
      required: true,
      tooltip:
        "Curva da dosagem nas 12 peneiras; a tabela mostra o % passante ao lado.",
      tooltip_long:
        "DNIT 031/2024-ES §5.2 e Anexo B: a faixa de trabalho é a curva de projeto " +
        "± as tolerâncias da Tab. 3, sem extrapolar a faixa da Tab. 1. Digite a % " +
        "retida acumulada de projeto (passante = 100 − retida).",
      tableConfig: {
        rows: SERIE_031,
        aliasPrefix: "gr_proj",
      },
    },
    // === Marshall (T-40.B Phase 2a: table_replicates) ===
    // Antes: 12 campos flat ms_cp{1,2,3}_{estabilidade,fluxo,massa_ar,massa_submersa}.
    // Agora: 1 campo table_replicates com cols=3 CPs × rows=7 leituras
    // (T-187: +espessura_mm e +fator_f — SPECS §Qualidade-Formulas-R3 §5).
    // Projection layer restaura aliases ms_{col}_{row} (ex.: ms_cp1_estabilidade).
    {
      name: "ms_cp_tabela",
      label: "Marshall — 3 CPs × 7 leituras",
      tipo: "table_replicates",
      required: true,
      tooltip:
        "E lida (kN, sem correção), fluência (mm), massas seca/submersa/SSS (g), " +
        "espessura média (mm) e fator f (vazio = 1).",
      tooltip_long:
        "DNIT 447/2024-ME: a linha estabilidade é a carga lida E; E' = f × E (§7 " +
        "Eq. 1), com f da Tab. A1 pela espessura média de 4 leituras, digitado por CP " +
        "(Ruling R3-3: a transcrição da Tab. A1 disponível é inconsistente e não pode " +
        "ser codificada sem a íntegra). Espessura 63,5 ± 2,5 mm (§7). DNIT 428/2022-ME " +
        "§7.1 Eq. 6 (Gmb) e §6.1.4 Eq. 1 (absorção ≤ 2 %). 3 CPs (política do cliente, asfalto 12). " +
        "Equivalentes ASTM D6927 e ASTM D2726. SPECS §Qualidade-Formulas-R3 §5.",
      tableConfig: {
        cols: ["cp1", "cp2", "cp3"],
        rows: [
          "estabilidade",
          "fluxo",
          "massa_ar",
          "massa_submersa",
          "massa_ssd",
          "espessura_mm",
          "fator_f",
        ],
        aliasPrefix: "ms",
      },
    },
    // === Resistência à Tração — CPs 4-6 (DNIT 136/2018-ME) ===
    // A ficha prevê RT nos CPs 4-6 (Marshall usa 1-3).
    {
      name: "rt_tabela",
      label: "RT — 3 CPs (4 a 6)",
      tipo: "table_replicates",
      required: false,
      tooltip:
        "Resistência à tração por compressão diametral (MPa) dos CPs 4 a " +
        "6 — mesma leitura (DNIT 136/2018-ME).",
      tooltip_long:
        "DNIT 136/2018-ME. DNIT 031/2024-ES Tab. 4 e §7.2.4 c: RT ≥ 0,65 MPa, 1 " +
        "ensaio por dia; política do cliente, asfalto 10: 3 CP, o maior entre 0,65 MPa e o projeto.",
      tableConfig: {
        cols: ["cp4", "cp5", "cp6"],
        rows: ["rt_mpa"],
        aliasPrefix: "rt",
      },
    },
    // === Rice + volume CP (3 inputs) ===
    {
      name: "rice_gmm",
      label: "Gmm — Densidade máxima teórica (Rice)",
      tipo: "number",
      required: true,
      min: 1.5,
      max: 3.0,
      decimals: 3,
      tooltip: "Gmm adimensional (DNIT 427/2020-ME Eq. 1) da FE34.",
      // T-187 (SPECS §Qualidade-Formulas-R3 §5): DNIT 428/2022-ME §6.3.
      validations: [
        {
          tipo: "consistency",
          severidade: "alerta",
          mensagem:
            "Vv ≥ 10 %: a Eq. 6 da DNIT 428/2022-ME não se aplica; usar volume " +
            "geométrico (§6.3)",
          regra: ({ value, all_values }) => {
            const vv = vvDosCps(value, all_values);
            return vv === null || vv < 10;
          },
        },
      ],
    },
    {
      name: "gs_agregado",
      label: "Gsb — densidade relativa aparente da mistura de agregados",
      tipo: "number",
      required: true,
      min: 2.0,
      max: 3.2,
      decimals: 3,
      tooltip:
        "Gsb da DNIT 449/2024-PRO §4.2 Eq. 2: média harmônica ponderada das " +
        "densidades relativas APARENTES das frações (DNIT 413-ME graúdo, DNIT " +
        "411-ME miúdo; fíler: Gsb = Gsa, Nota 2). Não usar a densidade real (Gsa) " +
        "nem a efetiva (Gse): ambas superestimam o VAM.",
    },
    {
      name: "gb_ligante",
      label: "Gb — densidade do ligante",
      tipo: "number",
      required: true,
      default: 1.02,
      min: 0.95,
      max: 1.1,
      decimals: 3,
      tooltip: "DNIT 449/2024-PRO §4.3; densidade do CAP pela DNER-ME 193/96",
      tooltip_long:
        "Densidade relativa do ligante (Gb) usada no Gse (Eq. 3), na absorção de " +
        "ligante Pba (Eq. 4) e no ligante efetivo Pbe (Eq. 5), que entra na relação " +
        "fíler/asfalto (Eq. 6). SPECS §Qualidade-Formulas-R3 §5.",
    },
    {
      name: "rice_gmb_referencia",
      label: "Gmb referência (opcional)",
      tipo: "number",
      required: false,
      min: 1.5,
      max: 3.0,
      decimals: 3,
      tooltip:
        "Gmb bulk externa (FE22 sonda ou FE33 densímetro) — usada em " +
        "validações cruzadas. Quando omitida, ms_densidade_bulk_media é usada.",
    },
    {
      name: "gmb_projeto",
      label: "Gmb de projeto (dosagem)",
      tipo: "number",
      required: true,
      min: 1.5,
      max: 3.0,
      decimals: 3,
      tooltip:
        "Gmb do corpo de prova da dosagem — denominador do GC (DNIT 031/2024-ES §7.3.1).",
      tooltip_long:
        "Densidade aparente do corpo de prova moldado na dosagem (Marshall). GC do CP " +
        "moldado = Gmb médio dos CPs ÷ Gmb de projeto × 100 (DNIT 031/2024-ES §7.3.1; " +
        "indicador interno — o GC normativo é o da pista, FE22). Sem este valor o GC e " +
        "o status não são calculados. SPECS §Qualidade-Formulas-R3 §3.",
    },
    {
      name: "ms_volume_cp",
      label: "Volume do CP Marshall (cm³)",
      tipo: "number",
      required: false,
      default: 508,
      min: 400,
      max: 600,
      decimals: 1,
      tooltip:
        "Volume do CP (registro, DNIT 447/2024-ME §7 c). A correção da estabilidade " +
        "é pela espessura, não pelo volume (Tab. A1).",
    },
  ],
  formulas: [
    // ==========================================================================
    // Aba Teor de Ligante (10 fórmulas #1-10)
    // ==========================================================================

    // #1 — Teor de ligante bruto (branching MUFLA / ROTAREX com fator / SOXHLET sem fator)
    {
      id: "FE20_tl_teor_bruto",
      output: "tl_teor_bruto",
      formula_tex:
        "\\text{Teor} = \\begin{cases} \\frac{m_{14} - m_{16}}{m_{14}} \\times 100 - \\text{água} - \\text{filer} & \\text{Mufla} \\\\ \\frac{m_{14} - m_{16}}{m_{14}} \\times 100 \\times f_c & \\text{Rotarex} \\\\ \\frac{m_{14} - m_{16}}{m_{14}} \\times 100 & \\text{Soxhlet} \\end{cases}",
      formula_expr:
        'metodo_teor == "MUFLA" ? (tl_m14 - tl_m16) / tl_m14 * 100 - tl_agua - tl_filer : (metodo_teor == "ROTAREX" ? (tl_m14 - tl_m16) / tl_m14 * 100 * (sum(tl_fator_corr_rotarex) > 0 ? tl_fator_corr_rotarex : 1) : (tl_m14 - tl_m16) / tl_m14 * 100)',
      vars: [
        { campo: "metodo_teor", descricao: "Método de teor (SOXHLET/MUFLA/ROTAREX)" },
        { campo: "tl_m14", descricao: "Massa total úmida (g)" },
        { campo: "tl_m16", descricao: "Massa seca pós-processo (g)" },
        { campo: "tl_agua", descricao: "Teor umidade (%)" },
        { campo: "tl_filer", descricao: "Teor fíler (%)" },
        { campo: "tl_fator_corr_rotarex", descricao: "Fator correção Rotarex (só ROTAREX; vazio = 1)" },
      ],
      norma: "DNIT 158/2011-ME §4 / ASTM D6307",
      nota:
        "Substitui ASTM D6307 / DNER-ME 053/94 (norma anterior). Extração " +
        "(DNIT 158/2011-ME §4): teor = (massa da amostra − massa do agregado " +
        "extraído)/massa da amostra × 100, com a amostra seca a 110 °C antes da " +
        "extração (§3.2 b). O fator multiplica o resultado como função de " +
        "calibração do extrator, exigida por mistura pela DNIT 031/2024-ES §7.2.2. " +
        "Ignição: ASTM D6307, aceita pela DNIT 031/2024-ES §7.2.2 e pela política do cliente, " +
        "asfalto 06. DNER-ME 053/94 (Rotarex) segue vigente e citada na 031/2024, mas " +
        "não consta do asfalto 06. Ramo MUFLA (− tl_agua − tl_filer): subtração sem " +
        "respaldo nas fontes lidas; conferir íntegra da ASTM D6307. SOXHLET (padrão " +
        "desde T-187, DNIT 158/2011-ME) e ROTAREX seguem o ramo de extração. " +
        "Fator só para ROTAREX (revisão final T-187, SPECS §Qualidade-Formulas-R3): " +
        "SOXHLET usa a extração sem fator; ROTAREX sem fator salvo usa 1 " +
        "(sum() de vazio = 0). Corrigido em 2026-10 (T-187) — antes: todo método " +
        "≠ MUFLA multiplicava por tl_fator_corr_rotarex, e o default 1 nunca " +
        "gravado deixava o teor SOXHLET null.",
    },
    // #2 — Teor corrigido
    {
      id: "FE20_tl_teor_corrigido",
      output: "tl_teor_corrigido",
      formula_tex: "\\text{Teor}_{corr} = \\text{Teor}_{bruto} - m_{20}",
      formula_expr: "tl_teor_bruto - tl_m20",
      vars: [
        { campo: "tl_teor_bruto", descricao: "Teor bruto (#1)" },
        { campo: "tl_m20", descricao: "Correção (p.p.)" },
      ],
      norma: "DNIT 158/2011-ME §4",
      nota:
        "Substitui ASTM D6307 (norma anterior). Teor corrigido = teor " +
        "bruto − correção em p.p. A subtração de gramas de um percentual não tem " +
        "sentido dimensional (rótulo anterior 'g').",
    },
    // #3 — Delta vs projeto
    {
      id: "FE20_tl_delta_projeto",
      output: "tl_delta_projeto",
      formula_tex: "\\Delta = \\text{Teor}_{corr} - \\text{Teor}_{proj}",
      formula_expr: "tl_teor_corrigido - teor_projeto",
      vars: [
        { campo: "tl_teor_corrigido", descricao: "Teor corrigido (#2)" },
        { campo: "teor_projeto", descricao: "Teor projeto (atributo)" },
      ],
      norma: "DNIT 031/2024-ES §7.2.2",
      nota:
        "Substitui R7 (referência anterior). Diferença entre o teor " +
        "determinado e o teor de projeto. Tolerância ±0,3 % (DNIT 031/2024-ES " +
        "§7.2.2; política do cliente, asfalto 06/asfalto 07).",
    },
    // #4 — Status contrato (R7 ±0.3% default, configurável T-91)
    {
      id: "FE20_tl_status_contrato",
      output: "tl_status_contrato",
      formula_tex: "|\\Delta| \\leq \\text{tol}",
      formula_expr: "abs(tl_delta_projeto) <= lim_tl_tolerancia_pct ? 1 : 0",
      vars: [
        { campo: "tl_delta_projeto", descricao: "Delta projeto (#3)" },
        {
          campo: "lim_tl_tolerancia_pct",
          descricao:
            "Tolerância configurável por obra (T-91, limite_aceite " +
            "tipo tolerancia_teor_contrato, default 0,3 p.p.)",
        },
      ],
      norma: "DNIT 031/2024-ES §7.2.2 / política do cliente, asfalto 06",
      nota:
        "Teor dentro " +
        "de ±tolerância do teor de projeto = 1. Default 0,3 p.p. (DNIT 031/2024-ES " +
        "§7.2.2 = política do cliente, asfalto 06/07); configurável por obra " +
        "(lim_tl_tolerancia_pct), só mais restritivo. A 031/2024 condiciona a " +
        "tolerância ao atendimento dos parâmetros volumétricos (Tab. 4 e 5).",
    },
    // #5 — Classificação faixa típica CBUQ [DEDUZIDA]
    {
      id: "FE20_tl_teor_classificacao",
      output: "tl_teor_classificacao",
      formula_tex: "4 \\leq \\text{Teor} \\leq 7",
      formula_expr: "tl_teor_corrigido >= 4 && tl_teor_corrigido <= 7 ? 1 : 0",
      vars: [{ campo: "tl_teor_corrigido", descricao: "Teor corrigido (#2)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Faixa 4-7% é a ordem de grandeza típica do teor de ligante em " +
        "CBUQ convencional (PMQ ~5-7%; microrrevestimento ~7-9%). " +
        "Verificado em 2026-08-29: NÃO existe faixa absoluta de teor em " +
        "norma — a DNIT 031/2024-ES §Tabela 4 fixa o teor de PROJETO pela " +
        "dosagem (atendidos os parâmetros volumétricos) e o controle de " +
        "usinagem exige apenas ±0,3% em relação a esse teor de projeto. " +
        "O gate contratual real é `tl_status_contrato` (desvio vs " +
        "projeto); este campo é só triagem de sanidade. A atribuição " +
        "anterior à 'DNIT 095/2006-ES' era incorreta: a DNIT 095 é EM " +
        "(especificação do CAP puro), não a ES da mistura asfáltica.",
    },
    // #6 — Massa perdida percentual
    {
      id: "FE20_tl_massa_perda_pct",
      output: "tl_massa_perda_pct",
      formula_tex: "\\frac{m_{14} - m_{16}}{m_{14}} \\times 100",
      formula_expr: "(tl_m14 - tl_m16) / tl_m14 * 100",
      vars: [
        { campo: "tl_m14", descricao: "Massa úmida (g)" },
        { campo: "tl_m16", descricao: "Massa seca (g)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Perda de massa bruta (ligante + umidade). Típico CBUQ 5-10%. " +
        "Fora desta faixa sugere problema de ensaio.",
    },
    // #7 — Classificação perda (indicador interno)
    {
      id: "FE20_tl_perda_classificacao",
      output: "tl_perda_classificacao",
      formula_tex: "3 \\leq \\text{Perda} \\leq 8",
      formula_expr:
        "tl_massa_perda_pct >= 3 && tl_massa_perda_pct <= 8 ? 1 : 0",
      vars: [{ campo: "tl_massa_perda_pct", descricao: "Perda massa (#6)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Faixa perda 3-8% típica CBUQ (ligante ~5% + umidade ~1-2%). " +
        "Sanity check interno — não é critério de aprovação/reprovação do " +
        "lote, só alerta de possível erro de leitura acima de 8%.",
    },
    // #8 — Razão umidade/seco (indicador interno)
    {
      id: "FE20_tl_razao_umidade_seco",
      output: "tl_razao_umidade_seco",
      formula_tex: "\\frac{\\text{água}}{100} \\times \\frac{m_{14}}{m_{16}}",
      formula_expr: "(tl_agua / 100) * (tl_m14 / tl_m16)",
      vars: [
        { campo: "tl_agua", descricao: "Teor umidade (%)" },
        { campo: "tl_m14", descricao: "Massa úmida (g)" },
        { campo: "tl_m16", descricao: "Massa seca (g)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Razão umidade/massa seca — indicador auxiliar interno de água " +
        "livre na amostra, útil para auditoria. Não é critério normativo " +
        "nem gate de aprovação.",
    },
    // #9 — Status global teor
    {
      id: "FE20_tl_teor_status_global",      output: "tl_teor_status_global",
      formula_tex: "\\text{contrato} = 1 \\wedge \\text{classifica} = 1",
      formula_expr:
        "tl_status_contrato == 1 && tl_teor_classificacao == 1 ? 1 : 0",
      vars: [
        { campo: "tl_status_contrato", descricao: "Status contrato (#4)" },
        { campo: "tl_teor_classificacao", descricao: "Classificação (#5)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui combinação R7 + DNIT 095, referência anterior. Combina o " +
        "status contratual de teor com a triagem 4–7 % (indicador interno). Não é " +
        "gate: o gate de teor é tl_status_contrato.",
    },
    // #10 — Valida global
    {
      id: "FE20_tl_valida",
      output: "tl_valida",
      formula_tex: "m_{14} > 0 \\wedge m_{16} > 0 \\wedge m_{14} \\geq m_{16}",
      formula_expr: "tl_m14 > 0 && tl_m16 > 0 && tl_m14 >= tl_m16 ? 1 : 0",
      vars: [
        { campo: "tl_m14", descricao: "Massa úmida (g)" },
        { campo: "tl_m16", descricao: "Massa seca (g)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Massa úmida deve ser maior que seca (perda de ligante + água). " +
        "Inverso indica erro de leitura.",
    },

    // ==========================================================================
    // Aba Granulometria (59 fórmulas #11-69)
    // ==========================================================================

    // #11-22 — % Passante por peneira (12 fórmulas, série DNIT 031/2024-ES Tab. 1)
    ...FORMULAS_GR_PASSANDO,
    // #8a — Volumetria DNIT 449/2024-PRO Eq. 3–5 (T-187, SPECS
    // §Qualidade-Formulas-R3 §5). Exibidas na aba Rice + Volumetria, mas
    // declaradas AQUI: a F/A (#8b) lê vol_pbe e calcular() avalia na ordem.
    {
      id: "FE20_vol_gse",
      output: "vol_gse",
      formula_tex:
        "G_{se} = \\frac{100 - P_b}{\\frac{100}{G_{mm}} - \\frac{P_b}{G_b}}",
      formula_expr:
        "(100 - tl_teor_corrigido) / (100 / rice_gmm - tl_teor_corrigido / gb_ligante)",
      vars: [
        { campo: "tl_teor_corrigido", descricao: "Pb — teor corrigido (#2)" },
        { campo: "rice_gmm", descricao: "Gmm (input)" },
        { campo: "gb_ligante", descricao: "Gb — densidade do ligante (input)" },
      ],
      norma: "DNIT 449/2024-PRO §4.3 Eq. 3",
      nota:
        "Densidade efetiva do agregado a partir do Gmm da mistura, do teor Pb e do " +
        "Gb do ligante. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE20_vol_pba",
      output: "vol_pba",
      formula_tex:
        "P_{ba} = 100 \\cdot \\frac{G_{se} - G_{sb}}{G_{sb} \\cdot G_{se}} \\cdot G_b",
      formula_expr:
        "100 * (vol_gse - gs_agregado) / (gs_agregado * vol_gse) * gb_ligante",
      vars: [
        { campo: "vol_gse", descricao: "Gse (#8a)" },
        { campo: "gs_agregado", descricao: "Gsb — densidade aparente do agregado (input)" },
        { campo: "gb_ligante", descricao: "Gb — densidade do ligante (input)" },
      ],
      norma: "DNIT 449/2024-PRO §4.4 Eq. 4",
      nota:
        "Ligante absorvido, em % da massa de agregado. Negativo indica Gsb " +
        "superestimado ou Gmm subestimado (conferir os inputs). Novo em 2026-10 " +
        "(T-187).",
    },
    {
      id: "FE20_vol_pbe",
      output: "vol_pbe",
      formula_tex: "P_{be} = P_b - \\frac{P_{ba}}{100} \\cdot (100 - P_b)",
      formula_expr: "tl_teor_corrigido - vol_pba / 100 * (100 - tl_teor_corrigido)",
      vars: [
        { campo: "tl_teor_corrigido", descricao: "Pb — teor corrigido (#2)" },
        { campo: "vol_pba", descricao: "Pba (#8a)" },
      ],
      norma: "DNIT 449/2024-PRO §4.5 Eq. 5",
      nota:
        "Ligante efetivo (não absorvido), em % da massa da mistura. Novo em 2026-10 " +
        "(T-187).",
    },
    // #8b — Relação fíler/asfalto (DNIT 449/2024-PRO Eq. 6 = P200 / Pbe)
    // Declarada DEPOIS de #19 (gr_passando_200) e de #8a (vol_pbe): calcular()
    // avalia na ordem do array; antes de 2026-10 (T-182) ficava na aba Teor e
    // saía sempre null.
    {
      id: "FE20_tl_filer_betume_ratio",
      output: "tl_filer_betume_ratio",
      formula_tex: "\\frac{F}{A} = \\frac{P_{0,075}}{P_{be}}",
      formula_expr: "gr_passando_200 / vol_pbe",
      vars: [
        { campo: "gr_passando_200", descricao: "% passante #200 (#19)" },
        { campo: "vol_pbe", descricao: "Pbe — ligante efetivo (#8a)" },
      ],
      norma: "DNIT 449/2024-PRO §4.6 Eq. 6",
      nota:
        "F/A = P0,075 ÷ Pbe (ligante efetivo, Eq. 3 a 5, com Gb do ligante e Gsb do " +
        "agregado). Dividir pelo teor total Pb subestimava a F/A quando o agregado " +
        "absorve ligante. Sem gb_ligante a F/A e o status saem null. Corrigido em " +
        "2026-10 (T-187) — antes: gr_passando_200 / tl_teor_corrigido (Pb total; " +
        "norma citada 'DNIT 449/2024-PRO §4.6 Eq. 6 (com Pb; correção pendente " +
        "T-187)').",
    },
    // #8c — Status fíler/betume
    {
      id: "FE20_tl_status_filer_betume",
      output: "tl_status_filer_betume",
      formula_expr:
        "tl_filer_betume_ratio >= lim_filer_betume_min && tl_filer_betume_ratio <= lim_filer_betume_max ? 1 : 0",
      vars: [
        { campo: "tl_filer_betume_ratio", descricao: "Fíler/betume (#8b)" },
        { campo: "lim_filer_betume_min", descricao: "F/A mínima da obra (limite_aceite; default 0,6)" },
        { campo: "lim_filer_betume_max", descricao: "F/A máxima da obra (limite_aceite; default 1,6)" },
      ],
      norma: "DNIT 031/2024-ES Tab. 4 / política do cliente, asfalto 12",
      nota:
        "Proporção " +
        "fíler/asfalto 0,6 a 1,6 (DNIT 031/2024-ES Tab. 4, método DNIT 449/2024-PRO " +
        "Eq. 6; política do cliente, asfalto 12). Faixa configurável por obra (lim_filer_betume_min/max, " +
        "defaults 0,6 e 1,6; T-227 S3a.3). Sem os limites, null.",
    },
    // #20-22 — Estatísticas
    {
      id: "FE20_gr_passante_max",
      output: "gr_passante_max",
      formula_expr: `max(${SERIE_031.map((r) => `gr_passando_${r}`).join(", ")})`,
      vars: [
        { campo: "gr_passando_*", descricao: "12 peneiras passantes (#11-22)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota:
        "Corrigido em 2026-10 (T-187) — antes: max das 9 peneiras 5/8\" a nº 200 " +
        "(série trocada pela da DNIT 031/2024-ES Tab. 1).",
    },
    {
      id: "FE20_gr_passante_min",
      output: "gr_passante_min",
      formula_expr: `min(${SERIE_031.map((r) => `gr_passando_${r}`).join(", ")})`,
      vars: [{ campo: "gr_passando_*", descricao: "12 peneiras passantes (#11-22)" }],
      norma: "estatística descritiva (não normativa)",
      nota:
        "Corrigido em 2026-10 (T-187) — antes: min das 9 peneiras 5/8\" a nº 200 " +
        "(série trocada pela da DNIT 031/2024-ES Tab. 1).",
    },
    {
      id: "FE20_gr_passante_range",
      output: "gr_passante_range",
      formula_expr: "gr_passante_max - gr_passante_min",
      vars: [
        { campo: "gr_passante_max", descricao: "Máx (#20)" },
        { campo: "gr_passante_min", descricao: "Mín (#21)" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    // #23 — % Material fino
    {
      id: "FE20_gr_pct_material_fino",
      output: "gr_pct_material_fino",
      formula_expr: "gr_passando_200",
      vars: [{ campo: "gr_passando_200", descricao: "% passante #200 (#19)" }],
      norma: "DNIT 449/2024-PRO §3.11",
      nota:
        "Substitui DNER-ME 053/94 (norma anterior). Alias para " +
        "gr_passando_200 — % material fino (passante #200).",
    },
    // #24 — % Agregado graúdo
    {
      id: "FE20_gr_pct_agregado_graudo",
      output: "gr_pct_agregado_graudo",
      formula_expr: "100 - gr_passando_4",
      vars: [{ campo: "gr_passando_4", descricao: "% passante #4 (#14)" }],
      norma: "DNIT 449/2024-PRO §3.9",
      nota:
        "Substitui DNER-ME 053/94 (norma anterior). % retida acumulada na " +
        "nº 4 = 100 − passante nº 4 (agregado graúdo, DNIT 449/2024-PRO §3.9).",
    },
    // Curva de projeto + faixa de trabalho (36 fórmulas, T-187) — declaradas
    // antes do status, que lê gr_ft_min/_max_*.
    ...FORMULAS_GR_FAIXA_TRABALHO,
    // #25 — Status da faixa de trabalho nas 12 peneiras (DNIT 031/2024-ES §7.2.3)
    {
      id: "FE20_gr_status_faixa",
      output: "gr_status_faixa",
      formula_tex:
        "\\forall p:\\ FT_{min,p} \\leq \\%_{p} \\leq FT_{max,p}",
      formula_expr:
        SERIE_031.map(
          (r) => `gr_passando_${r} >= gr_ft_min_${r} && gr_passando_${r} <= gr_ft_max_${r}`
        ).join(" && ") + " ? 1 : 0",
      vars: [
        { campo: "gr_passando_*", descricao: "% passante da mistura (12 peneiras)" },
        { campo: "gr_ft_min_*", descricao: "Piso da faixa de trabalho por peneira" },
        { campo: "gr_ft_max_*", descricao: "Teto da faixa de trabalho por peneira" },
      ],
      norma: "DNIT 031/2024-ES §7.2.3 / política do cliente, asfalto 06",
      nota:
        "Substitui DNIT 095/2006-ES faixa B (referência anterior). A mistura " +
        "tem de ficar dentro da faixa de trabalho (curva de projeto ± Tab. 3, sem " +
        "extrapolar a faixa da Tab. 1) em todas as 12 peneiras; qualquer peneira " +
        "fora interrompe a produção (§7.2.3). Sem curva de projeto ou sem faixa, " +
        "null. Corrigido em 2026-10 (T-187) — antes: só nº 4 e nº 200 contra a " +
        "faixa B-19 (gr_passando_4 >= 35 && gr_passando_4 <= 63 && " +
        "gr_passando_200 >= 2 && gr_passando_200 <= 8 ? 1 : 0; norma 'DNIT " +
        "031/2024-ES Tab. 1 (faixa B-19)'). Corrigido em 2026-10 (T-182) — antes: " +
        "limites 28–60 (nº 4) e 3–8 (nº 200).",
    },

    // ==========================================================================
    // Aba Marshall — estabilidade + fluxo + densidade bulk + RT (33 fórmulas #70-102)
    // ==========================================================================

    // #26-28 — Densidade bulk por CP (método peso-volume deslocamento água)
    // Fórmula ASTM D2726: Gmb = A / (C - B) onde A = massa ar, B = massa submersa,
    // C = massa SSD
    // Aproximação: assume densidade água = 1.000 g/cm³ (sem correção temperatura)
    {
      id: "FE20_ms_cp1_densidade_bulk",
      output: "ms_cp1_densidade_bulk",
      formula_tex: "G_{mb,1} = \\frac{A_1}{C_1 - B_1}",
      formula_expr:
        "ms_cp1_massa_ar / (ms_cp1_massa_ssd - ms_cp1_massa_submersa)",
      vars: [
        { campo: "ms_cp1_massa_ar", descricao: "Massa seca ao ar CP1 (g)" },
        { campo: "ms_cp1_massa_submersa", descricao: "Massa submersa CP1 (g)" },
        { campo: "ms_cp1_massa_ssd", descricao: "Massa SSD CP1 (g)" },
      ],
      norma: "DNIT 428/2022-ME §7.1 Eq. 6",
      nota:
        "Substitui ASTM D2726 (norma anterior). Gmb = A/(C−B): A massa " +
        "seca, B submersa, C saturada com superfície seca, banho a (25 ± 1) °C. " +
        "Válida para Vv < 10 % e absorção ≤ 2 % (Eq. 1); acima de 2 %, refazer pelo " +
        "§6.2 (filme PVC, Eq. 8). Gmb é adimensional; massa específica aparente MEa " +
        "= 0,9971 × Gmb (Eq. 7). Equivalente ASTM D2726.",
    },
    {
      id: "FE20_ms_cp2_densidade_bulk",
      output: "ms_cp2_densidade_bulk",
      formula_expr:
        "ms_cp2_massa_ar / (ms_cp2_massa_ssd - ms_cp2_massa_submersa)",
      vars: [
        { campo: "ms_cp2_massa_ar", descricao: "Massa seca ao ar CP2 (g)" },
        { campo: "ms_cp2_massa_submersa", descricao: "Massa submersa CP2 (g)" },
        { campo: "ms_cp2_massa_ssd", descricao: "Massa SSD CP2 (g)" },
      ],
      norma: "DNIT 428/2022-ME §7.1 Eq. 6",
      nota:
        "Substitui ASTM D2726 (norma anterior). Ver CP1 (DNIT 428/2022-ME " +
        "Eq. 6; equivalente ASTM D2726).",
    },
    {
      id: "FE20_ms_cp3_densidade_bulk",
      output: "ms_cp3_densidade_bulk",
      formula_expr:
        "ms_cp3_massa_ar / (ms_cp3_massa_ssd - ms_cp3_massa_submersa)",
      vars: [
        { campo: "ms_cp3_massa_ar", descricao: "Massa seca ao ar CP3 (g)" },
        { campo: "ms_cp3_massa_submersa", descricao: "Massa submersa CP3 (g)" },
        { campo: "ms_cp3_massa_ssd", descricao: "Massa SSD CP3 (g)" },
      ],
      norma: "DNIT 428/2022-ME §7.1 Eq. 6",
      nota:
        "Substitui ASTM D2726 (norma anterior). Ver CP1 (DNIT 428/2022-ME " +
        "Eq. 6; equivalente ASTM D2726).",
    },
    // #28a — Absorção de água por CP (T-187, SPECS §Qualidade-Formulas-R3 §5)
    // A Eq. 6 da Gmb só vale com absorção ≤ 2 %; acima, refazer pelo §6.2.
    {
      id: "FE20_ms_cp1_absorcao_pct",
      output: "ms_cp1_absorcao_pct",
      formula_tex: "Abs_1 = 100 \\cdot \\frac{C_1 - A_1}{C_1 - B_1}",
      formula_expr:
        "100 * (ms_cp1_massa_ssd - ms_cp1_massa_ar) / (ms_cp1_massa_ssd - ms_cp1_massa_submersa)",
      vars: [
        { campo: "ms_cp1_massa_ar", descricao: "Massa seca ao ar CP1 (g)" },
        { campo: "ms_cp1_massa_submersa", descricao: "Massa submersa CP1 (g)" },
        { campo: "ms_cp1_massa_ssd", descricao: "Massa SSD CP1 (g)" },
      ],
      norma: "DNIT 428/2022-ME §6.1.4 Eq. 1",
      nota: "Absorção de água do CP = 100·(C − A)/(C − B). Novo em 2026-10 (T-187).",
    },
    {
      id: "FE20_ms_cp2_absorcao_pct",
      output: "ms_cp2_absorcao_pct",
      formula_expr:
        "100 * (ms_cp2_massa_ssd - ms_cp2_massa_ar) / (ms_cp2_massa_ssd - ms_cp2_massa_submersa)",
      vars: [
        { campo: "ms_cp2_massa_ar", descricao: "Massa seca ao ar CP2 (g)" },
        { campo: "ms_cp2_massa_submersa", descricao: "Massa submersa CP2 (g)" },
        { campo: "ms_cp2_massa_ssd", descricao: "Massa SSD CP2 (g)" },
      ],
      norma: "DNIT 428/2022-ME §6.1.4 Eq. 1",
      nota: "Absorção de água do CP = 100·(C − A)/(C − B). Novo em 2026-10 (T-187).",
    },
    {
      id: "FE20_ms_cp3_absorcao_pct",
      output: "ms_cp3_absorcao_pct",
      formula_expr:
        "100 * (ms_cp3_massa_ssd - ms_cp3_massa_ar) / (ms_cp3_massa_ssd - ms_cp3_massa_submersa)",
      vars: [
        { campo: "ms_cp3_massa_ar", descricao: "Massa seca ao ar CP3 (g)" },
        { campo: "ms_cp3_massa_submersa", descricao: "Massa submersa CP3 (g)" },
        { campo: "ms_cp3_massa_ssd", descricao: "Massa SSD CP3 (g)" },
      ],
      norma: "DNIT 428/2022-ME §6.1.4 Eq. 1",
      nota: "Absorção de água do CP = 100·(C − A)/(C − B). Novo em 2026-10 (T-187).",
    },
    {
      id: "FE20_ms_absorcao_status",
      output: "ms_absorcao_status",
      formula_tex: "\\max(Abs_i) \\leq Abs_{max}",
      formula_expr:
        "max(ms_cp1_absorcao_pct, ms_cp2_absorcao_pct, ms_cp3_absorcao_pct) <= lim_ms_absorcao_max_pct ? 1 : 0",
      vars: [
        { campo: "lim_ms_absorcao_max_pct", descricao: "Absorção máxima da obra (limite_aceite; default 2 %)" },
        { campo: "ms_cp1_absorcao_pct", descricao: "Absorção CP1 (#28a)" },
        { campo: "ms_cp2_absorcao_pct", descricao: "Absorção CP2 (#28a)" },
        { campo: "ms_cp3_absorcao_pct", descricao: "Absorção CP3 (#28a)" },
      ],
      norma: "DNIT 428/2022-ME §6.1.4",
      nota:
        "1 = todos os CPs com absorção ≤ 2 % (Eq. 6 da Gmb aplicável); 0 = refazer a " +
        "Gmb pelo §6.2 (filme PVC). max() ignora CP vazio: com dados parciais " +
        "(ex.: só CP1 ensaiado) o status pode sair 1 olhando só os CPs " +
        "preenchidos — conferir os 3 CPs antes de aceitar. Novo em 2026-10 (T-187). " +
        "Limite configurável (lim_ms_absorcao_max_pct, default 2 %; T-227 S3a.3).",
    },
    // #28b — Estabilidade corrigida E' = f × E e espessura por CP (T-187,
    // SPECS §Qualidade-Formulas-R3 §5; Ruling R3-3: f digitado por CP).
    {
      id: "FE20_ms_cp1_estabilidade_corrigida",
      output: "ms_cp1_estabilidade_corrigida",
      formula_tex: "E'_1 = f_1 \\cdot E_1",
      formula_expr:
        "ms_cp1_estabilidade * (sum(ms_cp1_fator_f) > 0 ? ms_cp1_fator_f : 1)",
      vars: [
        { campo: "ms_cp1_estabilidade", descricao: "Estabilidade lida E CP1 (kN)" },
        { campo: "ms_cp1_fator_f", descricao: "Fator f CP1 (Tab. A1; vazio = 1)" },
      ],
      norma: "DNIT 447/2024-ME §7 Eq. 1",
      nota:
        "E' = f × E, f da Tab. A1 pela espessura média do CP. f é input por CP " +
        "(Ruling R3-3): a transcrição da Tab. A1 disponível é inconsistente (f = 1,24 " +
        "em 63,5 mm) e não pode ser codificada sem a íntegra. f vazio = 1 (sum() de " +
        "vazio = 0). Novo em 2026-10 (T-187).",
    },
    {
      id: "FE20_ms_cp2_estabilidade_corrigida",
      output: "ms_cp2_estabilidade_corrigida",
      formula_expr:
        "ms_cp2_estabilidade * (sum(ms_cp2_fator_f) > 0 ? ms_cp2_fator_f : 1)",
      vars: [
        { campo: "ms_cp2_estabilidade", descricao: "Estabilidade lida E CP2 (kN)" },
        { campo: "ms_cp2_fator_f", descricao: "Fator f CP2 (Tab. A1; vazio = 1)" },
      ],
      norma: "DNIT 447/2024-ME §7 Eq. 1",
      nota:
        "Ver CP1 (E' = f × E; f vazio = 1; Ruling R3-3). Novo em 2026-10 (T-187).",
    },
    {
      id: "FE20_ms_cp3_estabilidade_corrigida",
      output: "ms_cp3_estabilidade_corrigida",
      formula_expr:
        "ms_cp3_estabilidade * (sum(ms_cp3_fator_f) > 0 ? ms_cp3_fator_f : 1)",
      vars: [
        { campo: "ms_cp3_estabilidade", descricao: "Estabilidade lida E CP3 (kN)" },
        { campo: "ms_cp3_fator_f", descricao: "Fator f CP3 (Tab. A1; vazio = 1)" },
      ],
      norma: "DNIT 447/2024-ME §7 Eq. 1",
      nota:
        "Ver CP1 (E' = f × E; f vazio = 1; Ruling R3-3). Novo em 2026-10 (T-187).",
    },
    {
      id: "FE20_ms_cp1_espessura_status",
      output: "ms_cp1_espessura_status",
      formula_expr:
        "ms_cp1_espessura_mm >= lim_ms_espessura_min_mm && ms_cp1_espessura_mm <= lim_ms_espessura_max_mm ? 1 : 0",
      vars: [
        { campo: "ms_cp1_espessura_mm", descricao: "Espessura média CP1 (mm)" },
        { campo: "lim_ms_espessura_min_mm", descricao: "Espessura mínima da obra (limite_aceite; default 61 mm)" },
        { campo: "lim_ms_espessura_max_mm", descricao: "Espessura máxima da obra (limite_aceite; default 66 mm)" },
      ],
      norma: "DNIT 447/2024-ME §7",
      nota:
        "Espessura do CP 63,5 ± 2,5 mm (61 a 66 mm, defaults de lim_ms_espessura_min/max_mm; " +
        "T-227 S3a.3). Vazia → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE20_ms_cp2_espessura_status",
      output: "ms_cp2_espessura_status",
      formula_expr:
        "ms_cp2_espessura_mm >= lim_ms_espessura_min_mm && ms_cp2_espessura_mm <= lim_ms_espessura_max_mm ? 1 : 0",
      vars: [
        { campo: "ms_cp2_espessura_mm", descricao: "Espessura média CP2 (mm)" },
        { campo: "lim_ms_espessura_min_mm", descricao: "Espessura mínima da obra (limite_aceite; default 61 mm)" },
        { campo: "lim_ms_espessura_max_mm", descricao: "Espessura máxima da obra (limite_aceite; default 66 mm)" },
      ],
      norma: "DNIT 447/2024-ME §7",
      nota:
        "Espessura do CP 63,5 ± 2,5 mm (61 a 66 mm, defaults de lim_ms_espessura_min/max_mm; " +
        "T-227 S3a.3). Vazia → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE20_ms_cp3_espessura_status",
      output: "ms_cp3_espessura_status",
      formula_expr:
        "ms_cp3_espessura_mm >= lim_ms_espessura_min_mm && ms_cp3_espessura_mm <= lim_ms_espessura_max_mm ? 1 : 0",
      vars: [
        { campo: "ms_cp3_espessura_mm", descricao: "Espessura média CP3 (mm)" },
        { campo: "lim_ms_espessura_min_mm", descricao: "Espessura mínima da obra (limite_aceite; default 61 mm)" },
        { campo: "lim_ms_espessura_max_mm", descricao: "Espessura máxima da obra (limite_aceite; default 66 mm)" },
      ],
      norma: "DNIT 447/2024-ME §7",
      nota:
        "Espessura do CP 63,5 ± 2,5 mm (61 a 66 mm, defaults de lim_ms_espessura_min/max_mm; " +
        "T-227 S3a.3). Vazia → null. Novo em 2026-10 (T-187).",
    },
    // #29-33 — Estabilidade estatísticas
    {
      id: "FE20_ms_estabilidade_media",
      output: "ms_estabilidade_media",
      formula_expr:
        "(ms_cp1_estabilidade_corrigida + ms_cp2_estabilidade_corrigida + " +
        "ms_cp3_estabilidade_corrigida) / 3",
      vars: [
        { campo: "ms_cp1_estabilidade_corrigida", descricao: "E' CP1 (kN, #28b)" },
        { campo: "ms_cp2_estabilidade_corrigida", descricao: "E' CP2 (kN, #28b)" },
        { campo: "ms_cp3_estabilidade_corrigida", descricao: "E' CP3 (kN, #28b)" },
      ],
      norma: "DNIT 447/2024-ME §7 e",
      nota:
        "Substitui ASTM D6927 (norma anterior). Média das 3 estabilidades " +
        "corrigidas E' = f × E (Eq. 1, Tab. A1). A norma relata em kgf, ao inteiro; " +
        "aqui em kN (1 kgf = 9,80665 N). Equivalente ASTM D6927. Corrigido em 2026-10 " +
        "(T-187) — antes: (ms_cp1_estabilidade + ms_cp2_estabilidade + " +
        "ms_cp3_estabilidade) / 3 (carga lida, sem f).",
    },
    {
      id: "FE20_ms_estabilidade_min",
      output: "ms_estabilidade_min",
      formula_expr:
        "min(ms_cp1_estabilidade_corrigida, ms_cp2_estabilidade_corrigida, " +
        "ms_cp3_estabilidade_corrigida)",
      vars: [
        { campo: "ms_cp1_estabilidade_corrigida", descricao: "E' CP1 (kN, #28b)" },
        { campo: "ms_cp2_estabilidade_corrigida", descricao: "E' CP2 (kN, #28b)" },
        { campo: "ms_cp3_estabilidade_corrigida", descricao: "E' CP3 (kN, #28b)" },
      ],
      norma: "DNIT 447/2024-ME §7 e",
      nota:
        "Menor valor individual, usado no critério individual de estabilidade. " +
        "Corrigido em 2026-10 (T-187) — antes: min(ms_cp1_estabilidade, " +
        "ms_cp2_estabilidade, ms_cp3_estabilidade) (carga lida, sem f).",
    },
    {
      id: "FE20_ms_estabilidade_max",
      output: "ms_estabilidade_max",
      formula_expr:
        "max(ms_cp1_estabilidade_corrigida, ms_cp2_estabilidade_corrigida, " +
        "ms_cp3_estabilidade_corrigida)",
      vars: [
        { campo: "ms_cp1_estabilidade_corrigida", descricao: "E' CP1 (kN, #28b)" },
        { campo: "ms_cp2_estabilidade_corrigida", descricao: "E' CP2 (kN, #28b)" },
        { campo: "ms_cp3_estabilidade_corrigida", descricao: "E' CP3 (kN, #28b)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota:
        "Corrigido em 2026-10 (T-187) — antes: max(ms_cp1_estabilidade, " +
        "ms_cp2_estabilidade, ms_cp3_estabilidade) (carga lida, sem f).",
    },
    {
      id: "FE20_ms_estabilidade_range",
      output: "ms_estabilidade_range",
      formula_expr: "ms_estabilidade_max - ms_estabilidade_min",
      vars: [
        { campo: "ms_estabilidade_max", descricao: "Máx (#31)" },
        { campo: "ms_estabilidade_min", descricao: "Mín (#30)" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "FE20_ms_estabilidade_desvio_pct",
      output: "ms_estabilidade_desvio_pct",
      formula_expr: "ms_estabilidade_range / ms_estabilidade_media * 100",
      vars: [
        { campo: "ms_estabilidade_range", descricao: "Range (#32)" },
        { campo: "ms_estabilidade_media", descricao: "Média (#29)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui ASTM D6927 (norma anterior). Amplitude relativa " +
        "(amplitude/média × 100). A DNIT 447/2024-ME não fixa limite de dispersão " +
        "da estabilidade; o '< 20 %' é referência interna.",
    },
    // #34-37 — Fluxo estatísticas
    {
      id: "FE20_ms_fluxo_media",
      output: "ms_fluxo_media",
      formula_expr: "(ms_cp1_fluxo + ms_cp2_fluxo + ms_cp3_fluxo) / 3",
      vars: [
        { campo: "ms_cp1_fluxo", descricao: "Fluxo CP1 (mm)" },
        { campo: "ms_cp2_fluxo", descricao: "Fluxo CP2 (mm)" },
        { campo: "ms_cp3_fluxo", descricao: "Fluxo CP3 (mm)" },
      ],
      norma: "DNIT 447/2024-ME §7 f",
      nota:
        "Substitui ASTM D6927 (norma anterior). Média das 3 fluências em " +
        "mm, lidas no pico de estabilidade ou pela tangente transladada (§6 k–m, " +
        "Fig. B1). Equivalente ASTM D6927.",
    },
    {
      id: "FE20_ms_fluxo_min",
      output: "ms_fluxo_min",
      formula_expr: "min(ms_cp1_fluxo, ms_cp2_fluxo, ms_cp3_fluxo)",
      vars: [{ campo: "ms_cp*_fluxo", descricao: "Fluxo 3 CPs" }],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "FE20_ms_fluxo_max",
      output: "ms_fluxo_max",
      formula_expr: "max(ms_cp1_fluxo, ms_cp2_fluxo, ms_cp3_fluxo)",
      vars: [{ campo: "ms_cp*_fluxo", descricao: "Fluxo 3 CPs" }],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "FE20_ms_fluxo_range",
      output: "ms_fluxo_range",
      formula_expr: "ms_fluxo_max - ms_fluxo_min",
      vars: [
        { campo: "ms_fluxo_max", descricao: "Máx" },
        { campo: "ms_fluxo_min", descricao: "Mín" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    // #38-41 — Densidade bulk estatísticas
    {
      id: "FE20_ms_densidade_bulk_media",
      output: "ms_densidade_bulk_media",
      formula_expr:
        "(ms_cp1_densidade_bulk + ms_cp2_densidade_bulk + ms_cp3_densidade_bulk) / 3",
      vars: [
        { campo: "ms_cp1_densidade_bulk", descricao: "Densidade bulk CP1 (#26)" },
        { campo: "ms_cp2_densidade_bulk", descricao: "Densidade bulk CP2 (#27)" },
        { campo: "ms_cp3_densidade_bulk", descricao: "Densidade bulk CP3 (#28)" },
      ],
      norma: "DNIT 447/2024-ME §7 d / DNIT 428/2022-ME",
      nota:
        "Substitui ASTM D2726 (norma anterior). Gmb médio do grupo de 3 " +
        "CPs. A DNIT 447/2024-ME §5 f exige cada valor individual a menos de ± " +
        "0,020 da média (verificado em ms_status_gmb_grupo, T-187).",
    },
    {
      id: "FE20_ms_densidade_bulk_min",
      output: "ms_densidade_bulk_min",
      formula_expr:
        "min(ms_cp1_densidade_bulk, ms_cp2_densidade_bulk, ms_cp3_densidade_bulk)",
      vars: [{ campo: "ms_cp*_densidade_bulk", descricao: "Densidade bulk 3 CPs" }],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "FE20_ms_densidade_bulk_max",
      output: "ms_densidade_bulk_max",
      formula_expr:
        "max(ms_cp1_densidade_bulk, ms_cp2_densidade_bulk, ms_cp3_densidade_bulk)",
      vars: [{ campo: "ms_cp*_densidade_bulk", descricao: "Densidade bulk 3 CPs" }],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "FE20_ms_densidade_bulk_range",
      output: "ms_densidade_bulk_range",
      formula_expr: "ms_densidade_bulk_max - ms_densidade_bulk_min",
      vars: [
        { campo: "ms_densidade_bulk_max", descricao: "Máx" },
        { campo: "ms_densidade_bulk_min", descricao: "Mín" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    // #41a — Gmb do grupo (T-187, SPECS §Qualidade-Formulas-R3 §5)
    {
      id: "FE20_ms_status_gmb_grupo",
      output: "ms_status_gmb_grupo",
      formula_tex: "|G_{mb,i} - \\bar{G}_{mb}| < \\Delta_{max}",
      formula_expr:
        "ms_densidade_bulk_max - ms_densidade_bulk_media < lim_gmb_grupo_max && " +
        "ms_densidade_bulk_media - ms_densidade_bulk_min < lim_gmb_grupo_max ? 1 : 0",
      vars: [
        { campo: "ms_densidade_bulk_media", descricao: "Gmb médio (#38)" },
        { campo: "ms_densidade_bulk_min", descricao: "Gmb mínimo (#39)" },
        { campo: "ms_densidade_bulk_max", descricao: "Gmb máximo (#40)" },
        { campo: "lim_gmb_grupo_max", descricao: "Dispersão máxima da obra (limite_aceite; default 0,020 g/cm³)" },
      ],
      norma: "DNIT 447/2024-ME §5 f",
      nota:
        "1 = todo CP com Gmb a menos de 0,020 da média do grupo (basta conferir o " +
        "máximo e o mínimo); 0 = descartar o CP fora e moldar outro. CP sem massas " +
        "→ média null → null. Novo em 2026-10 (T-187). Limite configurável " +
        "(lim_gmb_grupo_max, default 0,020; T-227 S3a.3).",
    },
    // #42-43 — Status Marshall
    {
      id: "FE20_ms_status_estabilidade",
      output: "ms_status_estabilidade",
      formula_tex: "E'_{min} \\geq E_{lim}",
      formula_expr: "ms_estabilidade_min >= lim_ms_estab_min_kn ? 1 : 0",
      vars: [
        { campo: "ms_estabilidade_min", descricao: "Mínimo individual (#30)" },
        { campo: "lim_ms_estab_min_kn", descricao: "Estabilidade mínima da obra (limite_aceite; default 4,903 kN = 500 kgf)" },
      ],
      norma: "DNIT 031/2024-ES Tab. 4 / política do cliente, asfalto 12",
      nota:
        "Estabilidade " +
        "Marshall corrigida ≥ 500 kgf = 4,903 kN (1 kgf = 9,80665 N), avaliação " +
        "individual (DNIT 031/2024-ES Tab. 4 e Anexo E; política do cliente, asfalto 12, quando a " +
        "dosagem for Marshall). O limiar 4,9 aceitava 499,7 kgf. Corrigido em " +
        "2026-10 (T-182) — antes: ms_estabilidade_min >= 4.9 ? 1 : 0. Mínimo configurável " +
        "por obra (lim_ms_estab_min_kn, default 4,903; a política do cliente pede 8 kN; T-227 S3a.3).",
    },
    {
      id: "FE20_ms_status_fluxo",
      output: "ms_status_fluxo",
      formula_tex: "F_{min} \\leq F_{med} \\leq F_{max}",
      formula_expr: "ms_fluxo_media >= lim_ms_fluxo_min_mm && ms_fluxo_media <= lim_ms_fluxo_max_mm ? 1 : 0",
      vars: [
        { campo: "ms_fluxo_media", descricao: "Média (#34)" },
        { campo: "lim_ms_fluxo_min_mm", descricao: "Fluência mínima da obra (limite_aceite; default 2 mm)" },
        { campo: "lim_ms_fluxo_max_mm", descricao: "Fluência máxima da obra (limite_aceite; default 4 mm)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Faixa Marshall clássica de fluência 2-4 mm (literatura: Asphalt " +
        "Institute MS-2 / Bernucci et al.). Indica trabalhabilidade — " +
        "fluência baixa = mistura rígida demais; alta = plástica demais. " +
        "Verificado em 2026-08-29: a DNIT 031/2024-ES **não estabelece " +
        "critério de fluência** — sua Tabela 4 (requisitos para projeto) " +
        "cobre Vv, RBV, VAM, F/A, RT, DUI e Estabilidade Marshall ≥500 " +
        "kgf, e cita a DNIT 447-ME apenas como método de ensaio de " +
        "estabilidade E fluência. Portanto a fluência é medida e " +
        "registrada, mas não é gate de aprovação normativo. Faixa configurável por obra " +
        "(lim_ms_fluxo_min/max_mm, defaults 2 e 4; política do cliente asfalto 12; T-227 S3a.3).",
    },
    // #44-45 — Razões e validação
    {
      id: "FE20_ms_razao_estabilidade_fluxo",
      output: "ms_razao_estabilidade_fluxo",
      formula_tex: "\\frac{E_{med}}{F_{med}}",
      formula_expr: "ms_estabilidade_media / ms_fluxo_media",
      vars: [
        { campo: "ms_estabilidade_media", descricao: "Estabilidade média" },
        { campo: "ms_fluxo_media", descricao: "Fluxo médio" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Quociente Marshall clássico (kN/mm) — indicador interno de " +
        "rigidez relativa (misturas rígidas têm quociente alto). " +
        "Informativo; não é critério normativo nem gate de aprovação.",
    },
    {
      id: "FE20_ms_valida_global",
      output: "ms_valida_global",
      formula_expr:
        "ms_estabilidade_media > 0 && ms_fluxo_media > 0 && ms_densidade_bulk_media > 0 ? 1 : 0",
      vars: [
        { campo: "ms_estabilidade_media", descricao: "Estabilidade média" },
        { campo: "ms_fluxo_media", descricao: "Fluxo médio" },
        { campo: "ms_densidade_bulk_media", descricao: "Densidade bulk média" },
      ],
      norma: "indicador interno (não normativo)",
    },
    // #45b — RT média (CPs 4-6, DNIT 136/2018-ME)
    {
      id: "FE20_rt_media",
      output: "rt_media",
      formula_tex: "\\bar{RT} = \\frac{RT_4 + RT_5 + RT_6}{3}",
      formula_expr: "(rt_cp4_rt_mpa + rt_cp5_rt_mpa + rt_cp6_rt_mpa) / 3",
      vars: [
        { campo: "rt_cp4_rt_mpa", descricao: "RT cp 4 (MPa)" },
        { campo: "rt_cp5_rt_mpa", descricao: "RT cp 5 (MPa)" },
        { campo: "rt_cp6_rt_mpa", descricao: "RT cp 6 (MPa)" },
      ],
      norma: "DNIT 136/2018-ME / política do cliente, asfalto 10",
      nota:
        "Substitui DNIT 136/2018-ME (referência anterior). " +
        "Média da RT dos CPs 4 a 6 (3 CP por ensaio, política do cliente, asfalto 10). Cálculo " +
        "individual da RT: DNIT 136/2018-ME.",
    },
    // #45c — Status RT (≥ 0,65 MPa)
    {
      id: "FE20_rt_status",
      output: "rt_status",
      formula_expr: "rt_media >= lim_rt_min_mpa ? 1 : 0",
      vars: [
        { campo: "rt_media", descricao: "RT média (#45b)" },
        {
          campo: "lim_rt_min_mpa",
          descricao: "RT mínima da obra (limite_aceite, ficha_gates.ts)",
        },
      ],
      norma: "DNIT 031/2024-ES Tab. 4; política do cliente, asfalto 10 (o maior entre 0,65 MPa e o do projeto)",
      nota:
        "RT mínima configurável " +
        "por obra (lim_rt_min_mpa, default 0,65 MPa da Tab. 4; a obra informa o do " +
        "projeto quando maior). Sem o limite, null. 1 ensaio por dia de produção " +
        "(031/2024 §7.2.4 c). Corrigido em 2026-10 (T-187) — antes: rt_media >= " +
        "0.65 ? 1 : 0 (norma 'DNIT 031/2024-ES Tab. 4 / política do cliente, asfalto 10').",
    },

    // ==========================================================================
    // Aba Rice + Volumetria (15 fórmulas #103-117)
    // ==========================================================================

    // #46 — Densidade máxima teórica kg/m³
    {
      id: "FE20_rice_densidade_maxima_kgm3",
      output: "rice_densidade_maxima_kgm3",
      formula_tex: "ME_{mm} = 0{,}9971 \\cdot G_{mm} \\cdot 1000",
      formula_expr: "rice_gmm * 0.9971 * 1000",
      vars: [{ campo: "rice_gmm", descricao: "Gmm (input)" }],
      norma: "DNIT 427/2020-ME Eq. 2",
      nota:
        "Substitui ASTM D2041 (norma anterior). Massa específica máxima " +
        "medida a 25 °C em kg/m³ (Eq. 2, água a 25 °C = 0,9971 g/cm³). Equivalente " +
        "ASTM D2041. Corrigido em 2026-10 (T-182) — antes: rice_gmm * 0.997 * 1000.",
    },
    // #47 — Sanity Gmm
    {
      id: "FE20_rice_faixa_gmm_valida",
      output: "rice_faixa_gmm_valida",
      formula_expr: "rice_gmm >= 2.0 && rice_gmm <= 2.8 ? 1 : 0",
      vars: [{ campo: "rice_gmm", descricao: "Gmm" }],
      norma: "indicador interno (não normativo)",
      nota: "CBUQ típico 2.4-2.7. Fora de 2.0-2.8 indica erro de ensaio.",
    },
    // #48 — Vv (vazios mistura) — R1
    {
      id: "FE20_vol_vv",
      output: "vol_vv",
      formula_tex: "V_v = \\frac{G_{mm} - G_{mb}}{G_{mm}} \\times 100",
      formula_expr: "(rice_gmm - ms_densidade_bulk_media) / rice_gmm * 100",
      vars: [
        { campo: "rice_gmm", descricao: "Gmm (input)" },
        { campo: "ms_densidade_bulk_media", descricao: "Gmb médio (#38)" },
      ],
      norma: "DNIT 449/2024-PRO §4.7 Eq. 7",
      nota:
        "Vv =" +
        "100·(1 − Gmb/Gmm), com Gmm adimensional da DNIT 427/2020-ME. Calcular a " +
        "partir do Gmb médio equivale à média dos Vv por CP (relação linear). " +
        "Equivalente AASHTO T269.",
    },
    // #49 — VAM (sem Rice disponível)
    {
      id: "FE20_vol_vam",
      output: "vol_vam",
      formula_tex: "VAM = 100 - \\frac{P_s \\cdot G_{mb}}{G_{sb}}",
      formula_expr:
        "100 - (100 - tl_teor_corrigido) * ms_densidade_bulk_media / gs_agregado",
      vars: [
        { campo: "ms_densidade_bulk_media", descricao: "Gmb médio (#38)" },
        { campo: "tl_teor_corrigido", descricao: "Teor de ligante corrigido (#2)" },
        { campo: "gs_agregado", descricao: "Gsb — densidade relativa aparente da mistura de agregados" },
      ],
      norma: "DNIT 449/2024-PRO §4.8 Eq. 8",
      nota:
        "Substitui Asphalt Institute MS-2 (referência anterior). " +
        "VAM = 100 − Ps·Gmb/Gsb, Ps = 100 − Pb (Nota 1). O " +
        "input Gsb é a densidade real do agregado.",
    },
    // #50 — PBF (VFB — vazios preenchidos com betume)
    {
      id: "FE20_vol_pbf",
      output: "vol_pbf",
      formula_tex: "PBF = \\frac{VAM - V_v}{VAM} \\times 100",
      formula_expr: "(vol_vam - vol_vv) / vol_vam * 100",
      vars: [
        { campo: "vol_vam", descricao: "VAM (#49)" },
        { campo: "vol_vv", descricao: "Vv (#48)" },
      ],
      norma: "DNIT 449/2024-PRO §4.9 Eq. 9",
      nota:
        "Substitui Asphalt Institute MS-2 (referência anterior). RBV (relação " +
        "betume/vazios; PBF/VFB na literatura) = 100·(VAM − Vv)/VAM.",
    },
    // #51 — Grau de compactação do CP moldado (R4; T-187: contra a Gmb de projeto)
    {
      id: "FE20_vol_grau_compactacao",
      output: "vol_grau_compactacao",
      formula_tex:
        "GC = \\frac{G_{mb}}{G_{mb,proj}} \\times 100",
      formula_expr: "ms_densidade_bulk_media / gmb_projeto * 100",
      vars: [
        { campo: "ms_densidade_bulk_media", descricao: "Gmb médio dos CPs (#38)" },
        { campo: "gmb_projeto", descricao: "Gmb de projeto (dosagem, input)" },
      ],
      norma:
        "indicador interno — GC do CP moldado contra a Gmb de projeto; a DNIT " +
        "031/2024-ES §7.3.1 define o GC para a pista (FE22)",
      nota:
        "Sem gmb_projeto o " +
        "_safe_eval propaga null e o GC (e vol_status_gc) saem null, nunca " +
        "aprovados. Corrigido em 2026-10 (T-187) — antes: base Gmm (default) ou " +
        "densidade de projeto ÷ 997,1 (T-99).",
    },
    // #52 — Status Vv (R3, por camada, configurável T-91)
    {
      id: "FE20_vol_status_vv",
      output: "vol_status_vv",
      formula_tex:
        "\\text{rolamento}: V_{v,min} \\leq V_v \\leq V_{v,max} \\quad | \\quad \\text{binder idem}",
      formula_expr:
        "camada == \"rolamento\" ? (vol_vv >= lim_vol_vv_rolamento_min && vol_vv <= lim_vol_vv_rolamento_max ? 1 : 0) : (vol_vv >= lim_vol_vv_binder_min && vol_vv <= lim_vol_vv_binder_max ? 1 : 0)",
      vars: [
        { campo: "vol_vv", descricao: "Vv (#48)" },
        { campo: "camada", descricao: "Camada (rolamento/binder)" },
        {
          campo: "lim_vol_vv_rolamento_min/_max, lim_vol_vv_binder_min/_max",
          descricao:
            "Faixa configurável por obra (T-91, limite_aceite tipo " +
            "volumetria_vv, default 3-5% — DNIT 031/2024-ES Tab. 4)",
        },
      ],
      norma: "DNIT 031/2024-ES Tab. 4 / política do cliente, asfalto 12",
      nota:
        "Vv 3 a 5 % (DNIT " +
        "031/2024-ES Tab. 4, sem distinção de camada; política do cliente, asfalto 12). O default " +
        "anterior de binder (4–6 %) não consta da 031/2024 e passou a 3–5 " +
        "%. Configurável por obra (lim_vol_vv_*), só mais restritivo.",
    },
    // #53 — Status VAM (mínimo por TMN × Vv de dosagem, configurável T-91)
    {
      id: "FE20_vol_status_vam",
      output: "vol_status_vam",
      formula_expr:
        'vol_vam >= (tmn_mm == 9.5 ? lim_vol_vam_tnm_9_5_vv3 + (min(max(vol_vv, 3), 4) - 3) * (lim_vol_vam_tnm_9_5_vv4 - lim_vol_vam_tnm_9_5_vv3) + (min(max(vol_vv, 4), 5) - 4) * (lim_vol_vam_tnm_9_5_vv5 - lim_vol_vam_tnm_9_5_vv4) : (tmn_mm == 12.5 ? lim_vol_vam_tnm_12_5_vv3 + (min(max(vol_vv, 3), 4) - 3) * (lim_vol_vam_tnm_12_5_vv4 - lim_vol_vam_tnm_12_5_vv3) + (min(max(vol_vv, 4), 5) - 4) * (lim_vol_vam_tnm_12_5_vv5 - lim_vol_vam_tnm_12_5_vv4) : (tmn_mm == 19 ? lim_vol_vam_tnm_19_vv3 + (min(max(vol_vv, 3), 4) - 3) * (lim_vol_vam_tnm_19_vv4 - lim_vol_vam_tnm_19_vv3) + (min(max(vol_vv, 4), 5) - 4) * (lim_vol_vam_tnm_19_vv5 - lim_vol_vam_tnm_19_vv4) : lim_vol_vam_tnm_25_vv3 + (min(max(vol_vv, 3), 4) - 3) * (lim_vol_vam_tnm_25_vv4 - lim_vol_vam_tnm_25_vv3) + (min(max(vol_vv, 4), 5) - 4) * (lim_vol_vam_tnm_25_vv5 - lim_vol_vam_tnm_25_vv4)))) ? 1 : 0',
      vars: [
        { campo: "vol_vam", descricao: "VAM (#49)" },
        { campo: "tmn_mm", descricao: "TMN (atributo)" },
        { campo: "vol_vv", descricao: "Vv de dosagem (#48)" },
        {
          campo: "lim_vol_vam_tnm_*_vv*",
          descricao:
            "12 valores configuráveis por obra (T-91, limite_aceite tipo " +
            "volumetria_vam — 4 TNM × 3 pontos de Vv)",
        },
      ],
      norma: "DNIT 031/2024-ES Tab. 5",
      nota:
        "VAM " +
        "mínimo por TNM e Vv (DNIT 031/2024-ES Tab. 5): cresce com o Vv (9,5 mm: " +
        "14/15/16 % para Vv 3/4/5 %), interpolado linearmente para Vv não inteiro " +
        "(nota ¹ da Tab. 5). Vv ≤ 3 usa o mínimo de 3 %; Vv ≥ 5 usa o de 5 %. " +
        "Configurável por obra (lim_vol_vam_*), só mais restritivo. TNM comparado " +
        "como número (tmn_mm == 9.5): o _safe_eval converte o select \"9.5\" em número " +
        "e o literal string \"9.5\" nunca casava, então todo TNM caía no ramo 25 mm. " +
        "Corrigido em " +
        "2026-10 (T-182) — antes: degrau sem interpolação (Vv ≥ 5 → vv5; Vv ≥ 4 → " +
        "vv4; senão vv3), com a tabela invertida.",
    },
    // #54 — Status PBF (65-75% ambas as camadas, configurável T-91)
    {
      id: "FE20_vol_status_pbf",
      output: "vol_status_pbf",
      formula_expr: "vol_pbf >= lim_vol_pbf_min && vol_pbf <= lim_vol_pbf_max ? 1 : 0",
      vars: [
        { campo: "vol_pbf", descricao: "PBF (#50)" },
        {
          campo: "lim_vol_pbf_min/_max",
          descricao:
            "Faixa configurável por obra (T-91, limite_aceite tipo " +
            "volumetria_rbv, default 65-75%)",
        },
      ],
      norma: "DNIT 031/2024-ES Tab. 4 / política do cliente, asfalto 12",
      nota:
        "RBV 65 a 75 % (DNIT " +
        "031/2024-ES Tab. 4; política do cliente, asfalto 12). Configurável por obra " +
        "(lim_vol_pbf_*), só mais restritivo.",
    },
    // #55 — Status GC (R4, configurável T-91)
    {
      id: "FE20_vol_status_gc",
      output: "vol_status_gc",
      formula_expr:
        "vol_grau_compactacao >= lim_vol_gc_min && vol_grau_compactacao <= lim_vol_gc_max ? 1 : 0",
      vars: [
        { campo: "vol_grau_compactacao", descricao: "GC (#51)" },
        {
          campo: "lim_vol_gc_min/_max",
          descricao:
            "Faixa configurável por obra (T-91, limite_aceite tipo " +
            "grau_compactacao, default 92-100%). As faixas min/max aplicam " +
            "sobre o GC do CP moldado (#51), calculado contra gmb_projeto " +
            "(T-187).",
        },
      ],
      norma: "DNIT 031/2024-ES §7.3.1 / política do cliente, asfalto 14",
      nota:
        "Faixa configurável " +
        "(lim_vol_gc_*). Os 97–100 % da DNIT 031/2024-ES §7.3.1 e da política do cliente, asfalto 14 " +
        "valem para a camada compactada em pista, contra a Gmb de projeto. Aqui o " +
        "GC é do CP moldado; o default 92–100 % não tem base normativa (ver T-187).",
    },
    // #56 — Rice status correlação
    {
      id: "FE20_rice_status_correlacao",
      output: "rice_status_correlacao",
      formula_expr: "rice_gmm > ms_densidade_bulk_media ? 1 : 0",
      vars: [
        { campo: "rice_gmm", descricao: "Gmm" },
        { campo: "ms_densidade_bulk_media", descricao: "Gmb médio" },
      ],
      norma: "indicador interno (não normativo)",
      nota: "Gmm deve ser maior que Gmb (senão Vv negativo).",
    },
    // #57 — Vv classificação (faixa ótima)
    {
      id: "FE20_vol_classificacao",
      output: "vol_classificacao",
      formula_expr: "vol_vv >= 4 && vol_vv <= 6 ? 1 : 0",
      vars: [{ campo: "vol_vv", descricao: "Vv (#48)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui DNIT 095/2006-ES (referência anterior). Faixa 4–6 % como " +
        "triagem interna. Não é o requisito da DNIT 031/2024-ES Tab. 4 (Vv 3 a 5 " +
        "%). A atribuição anterior à 'DNIT 095/2006-ES' era incorreta.",
    },
    // #58 — Gmm kg/m³ status
    {
      id: "FE20_rice_gmm_kgm3_status",
      output: "rice_gmm_kgm3_status",
      formula_expr:
        "rice_densidade_maxima_kgm3 >= 2400 && rice_densidade_maxima_kgm3 <= 2600 ? 1 : 0",
      vars: [{ campo: "rice_densidade_maxima_kgm3", descricao: "ρmax (#46)" }],
      norma: "indicador interno (não normativo)",
      nota: "Faixa típica CBUQ em kg/m³.",
    },
    // #59 — Vv classificação faixa qualitativa (1=ótimo, 2=aceitável, 3=reprovado)
    {
      id: "FE20_vol_vv_faixa_qualitativa",
      output: "vol_vv_faixa_qualitativa",
      formula_expr:
        "vol_vv >= 4 && vol_vv <= 6 ? 1 : (vol_vv >= 3 && vol_vv <= 7 ? 2 : 3)",
      vars: [{ campo: "vol_vv", descricao: "Vv (#48)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui DNIT 095/2006-ES (referência anterior). 1 = 4–6 %, 2 = 3–7 " +
        "%, 3 = fora. Classes internas; o requisito normativo é Vv 3 a 5 % (DNIT " +
        "031/2024-ES Tab. 4, gate vol_status_vv).",
    },
    // #60 — Status volumetria global
    {
      id: "FE20_vol_status_global",
      output: "vol_status_global",
      formula_expr:
        "vol_status_vv == 1 && vol_status_vam == 1 && vol_status_pbf == 1 && vol_status_gc == 1 ? 1 : 0",
      vars: [
        { campo: "vol_status_vv", descricao: "Status Vv (#52)" },
        { campo: "vol_status_vam", descricao: "Status VAM (#53)" },
        { campo: "vol_status_pbf", descricao: "Status PBF (#54)" },
        { campo: "vol_status_gc", descricao: "Status GC (#55)" },
      ],
      norma: "DNIT 031/2024-ES Tab. 4 e 5 / política do cliente, asfalto 12",
      nota:
        "Substitui R3+R4+DNIT 095, referência anterior. Conjunção dos 4 gates " +
        "volumétricos (Vv, VAM, RBV, GC).",
    },

    // ==========================================================================
    // Aba ISC — estatísticas + classificação final (24 fórmulas #118-141)
    // ==========================================================================

    // T-227 S3a.3 (DECISÃO-51 a): os indicadores internos `isc_*` (classes, cortes do
    // índice) e as sanidades de Gmm/Vv/teor ficam LITERAIS de propósito; só os gates
    // de aprovação leem `lim_*`.
    // #61 — Estabilidade classificação [DEDUZIDA]
    {
      id: "FE20_isc_estabilidade_classificacao",
      output: "isc_estabilidade_classificacao",
      formula_expr: "ms_estabilidade_media >= 8 ? 1 : (ms_estabilidade_media >= 4.903 ? 2 : 3)",
      vars: [{ campo: "ms_estabilidade_media", descricao: "Estabilidade média" }],
      norma: "indicador interno (não normativo)",
      nota:
        "[SCORE INTERNO] 1=≥8 kN, 2=4,903-8 kN, 3=<4,903 kN. Piso da classe 2 = " +
        "4,903 kN (500 kgf, DNIT 031/2024-ES Tab. 4), critério individual; " +
        "atribuição normativa anterior (DNIT 095 tiers 12/9) removida por falsa. " +
        "Corrigido em 2026-10 (T-182) — antes: ms_estabilidade_media >= 8 ? 1 : " +
        "(ms_estabilidade_media >= 4.9 ? 2 : 3).",
    },
    // #62 — Fluxo classificação [DEDUZIDA]
    {
      id: "FE20_isc_fluxo_classificacao",
      output: "isc_fluxo_classificacao",
      formula_expr: "ms_fluxo_media >= 2 && ms_fluxo_media <= 4 ? 1 : 0",
      vars: [{ campo: "ms_fluxo_media", descricao: "Fluxo médio" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Versão binária (1/0) da mesma faixa clássica 2-4 mm de " +
        "`ms_status_fluxo`. A DNIT 031/2024-ES não fixa critério de " +
        "fluência (verificado 2026-08-29) — indicador de triagem, não " +
        "gate de aprovação.",
    },
    // #63 — Vv classificação binária
    {
      id: "FE20_isc_vv_classificacao",
      output: "isc_vv_classificacao",
      formula_expr: "vol_vv >= 4 && vol_vv <= 6 ? 1 : 0",
      vars: [{ campo: "vol_vv", descricao: "Vv (#48)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui DNIT 095/2006-ES (referência anterior). Faixa 4–6 % " +
        "binária, triagem interna (requisito normativo: 3 a 5 %, DNIT 031/2024-ES " +
        "Tab. 4).",
    },
    // #64 — VAM classificação
    {
      id: "FE20_isc_vam_classificacao",
      output: "isc_vam_classificacao",
      formula_expr: "vol_vam >= 14 ? 1 : 0",
      vars: [{ campo: "vol_vam", descricao: "VAM (#49)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui DNIT 095/2006-ES (referência anterior). VAM ≥ 14 % como " +
        "triagem interna. O mínimo normativo depende do TNM e do Vv (DNIT " +
        "031/2024-ES Tab. 5, gate vol_status_vam).",
    },
    // #65 — PBF classificação
    {
      id: "FE20_isc_pbf_classificacao",
      output: "isc_pbf_classificacao",
      formula_expr: "vol_pbf >= 65 && vol_pbf <= 78 ? 1 : 0",
      vars: [{ campo: "vol_pbf", descricao: "PBF (#50)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui Asphalt Institute MS-2 (referência anterior). Faixa 65–78 % " +
        "(literatura, Asphalt Institute MS-2). O requisito da DNIT 031/2024-ES Tab. " +
        "4 é 65–75 % (gate vol_status_pbf).",
    },
    // #66 — Teor classificação estrita
    {
      id: "FE20_isc_teor_classificacao",
      output: "isc_teor_classificacao",
      formula_expr: "tl_teor_corrigido >= 4.5 && tl_teor_corrigido <= 6.5 ? 1 : 0",
      vars: [{ campo: "tl_teor_corrigido", descricao: "Teor corrigido (#2)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Faixa estrita 4,5-6,5% — referência interna de qualidade, mais " +
        "apertada que a triagem de `tl_teor_classificacao` (4-7%). Não " +
        "normativa: a DNIT 031/2024-ES define o teor pela dosagem e " +
        "controla ±0,3% contra o teor de projeto, não por faixa absoluta " +
        "(verificado 2026-08-29).",
    },
    // #67 — Status contrato global (R1+R3+R4+R7)
    {
      id: "FE20_isc_status_contrato_global",
      output: "isc_status_contrato_global",
      formula_expr:
        "tl_status_contrato == 1 && ms_status_estabilidade == 1 && vol_status_vv == 1 && vol_status_vam == 1 && vol_status_pbf == 1 && tl_status_filer_betume == 1 && vol_status_gc == 1 && gr_status_faixa == 1 && rt_status == 1 && ms_absorcao_status == 1 && ms_status_gmb_grupo == 1 ? 1 : 0",
      vars: [
        { campo: "gr_status_faixa", descricao: "Status faixa de trabalho (#25)" },
        { campo: "rt_status", descricao: "Status RT (resistência à tração)" },
        { campo: "ms_absorcao_status", descricao: "Status absorção do CP" },
        { campo: "ms_status_gmb_grupo", descricao: "Status Gmb do grupo de CPs" },
        { campo: "tl_status_contrato", descricao: "Status teor R7 (#4)" },
        { campo: "ms_status_estabilidade", descricao: "Status estabilidade R7 (#42)" },
        { campo: "vol_status_vv", descricao: "Status Vv (#52)" },
        { campo: "vol_status_vam", descricao: "Status VAM (#53)" },
        { campo: "vol_status_pbf", descricao: "Status RBV/PBF (#54)" },
        { campo: "tl_status_filer_betume", descricao: "Status fíler/asfalto (#8c)" },
        { campo: "vol_status_gc", descricao: "Status GC (#55)" },
      ],
      norma: "DNIT 031/2024-ES §7.2.2 e Tab. 4–5 / política do cliente, asfalto 06 e asfalto 12",
      nota:
        "Lote aprovado " +
        "só se teor, estabilidade, Vv, VAM, RBV, F/A e GC atendem. A 031/2024 " +
        "condiciona a tolerância de teor aos parâmetros volumétricos; a política do cliente, " +
        "asfalto 12 exige Vv, VAM, RBV e F/A. O GC aqui é do CP moldado (ver T-187). " +
        "Corrigido em 2026-10 (T-182) — antes: tl_status_contrato == 1 && " +
        "ms_status_estabilidade == 1 && vol_status_vv == 1 && vol_status_gc == 1 ? " +
        "1 : 0. Ampliado em 2026-11 (auditoria fichas fase 0, A4): também exige " +
        "faixa de trabalho (gr_status_faixa), RT (rt_status), absorção " +
        "(ms_absorcao_status) e Gmb do grupo (ms_status_gmb_grupo). O avaliador " +
        "propaga null: se algum desses ensaios não foi lançado, o status global " +
        "fica vazio, nunca aprovado.",
    },
    // #68 — Valida global
    {
      id: "FE20_isc_valida_global",
      output: "isc_valida_global",
      formula_expr:
        "ms_estabilidade_media > 0 && vol_vv >= 0 && vol_vv <= 15 && tl_teor_corrigido > 0 ? 1 : 0",
      vars: [
        { campo: "ms_estabilidade_media", descricao: "Estabilidade média" },
        { campo: "vol_vv", descricao: "Vv" },
        { campo: "tl_teor_corrigido", descricao: "Teor" },
      ],
      norma: "indicador interno (não normativo)",
    },
    // #69 — Índice qualidade (indicador interno)
    {
      id: "FE20_isc_indice_qualidade",
      output: "isc_indice_qualidade",
      formula_expr:
        "(isc_estabilidade_classificacao == 1 ? 1 : 0) + (isc_fluxo_classificacao == 1 ? 1 : 0) + (isc_vv_classificacao == 1 ? 1 : 0) + (isc_vam_classificacao == 1 ? 1 : 0) + (isc_pbf_classificacao == 1 ? 1 : 0) + (isc_teor_classificacao == 1 ? 1 : 0)",
      vars: [
        { campo: "isc_estabilidade_classificacao", descricao: "Class. estabilidade (#61)" },
        { campo: "isc_fluxo_classificacao", descricao: "Class. fluxo (#62)" },
        { campo: "isc_vv_classificacao", descricao: "Class. Vv (#63)" },
        { campo: "isc_vam_classificacao", descricao: "Class. VAM (#64)" },
        { campo: "isc_pbf_classificacao", descricao: "Class. PBF (#65)" },
        { campo: "isc_teor_classificacao", descricao: "Class. teor (#66)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Score 0-6 (quantidade de classificações na faixa ótima) — índice " +
        "interno para ranquear qualidade do lote. Não é critério " +
        "normativo; usado só para triagem/exibição.",
    },
    // #70 — Status geral (indicador interno)
    {
      id: "FE20_isc_status_geral",
      output: "isc_status_geral",
      formula_expr:
        "isc_indice_qualidade >= 5 ? 1 : (isc_indice_qualidade >= 3 ? 2 : 3)",
      vars: [{ campo: "isc_indice_qualidade", descricao: "Índice (#69)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "1=aprovado (índice≥5), 2=condicional (3-4), 3=reprovado (<3) — " +
        "classificação interna derivada do índice de qualidade (#69), não " +
        "é gate normativo de aprovação do lote (o gate real é " +
        "`isc_status_contrato_global`, R1+R3+R4+R7).",
    },
    // #71 — Marshall score (0-4, indicador interno)
    {
      id: "FE20_isc_marshall_score",
      output: "isc_marshall_score",
      formula_expr:
        "(isc_estabilidade_classificacao == 1 ? 1 : 0) + (isc_fluxo_classificacao == 1 ? 1 : 0) + (isc_vv_classificacao == 1 ? 1 : 0) + (isc_vam_classificacao == 1 ? 1 : 0)",
      vars: [
        { campo: "isc_estabilidade_classificacao", descricao: "Class. estabilidade" },
        { campo: "isc_fluxo_classificacao", descricao: "Class. fluxo" },
        { campo: "isc_vv_classificacao", descricao: "Class. Vv" },
        { campo: "isc_vam_classificacao", descricao: "Class. VAM" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Score Marshall puro (4 parâmetros) — indicador interno de " +
        "triagem, não é critério normativo.",
    },
    // #72 — Volumetria score (0-3, indicador interno)
    {
      id: "FE20_isc_volumetria_score",
      output: "isc_volumetria_score",
      formula_expr:
        "(isc_vv_classificacao == 1 ? 1 : 0) + (isc_vam_classificacao == 1 ? 1 : 0) + (isc_pbf_classificacao == 1 ? 1 : 0)",
      vars: [
        { campo: "isc_vv_classificacao", descricao: "Class. Vv" },
        { campo: "isc_vam_classificacao", descricao: "Class. VAM" },
        { campo: "isc_pbf_classificacao", descricao: "Class. PBF" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Soma de 3 classificações binárias (Vv/VAM/PBF) — indicador " +
        "interno de triagem, não é critério normativo.",
    },
    // #73 — Estabilidade específica (indicador interno)
    {
      id: "FE20_isc_estabilidade_especifica",
      output: "isc_estabilidade_especifica",
      formula_expr: "ms_estabilidade_media / ms_densidade_bulk_media",
      vars: [
        { campo: "ms_estabilidade_media", descricao: "Estabilidade (kN)" },
        { campo: "ms_densidade_bulk_media", descricao: "Gmb (g/cm³)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "kN por g/cm³ — estabilidade normalizada por densidade, " +
        "indicador interno informativo. Não é critério normativo.",
    },
    // #74 — (isc_marshall_rigidez REMOVIDA 2026-08-15 — duplicava exatamente
    //  ms_razao_estabilidade_fluxo, #44; ver revisão das 75 fórmulas)
    // #75 — Teor proximidade % (indicador interno)
    {
      id: "FE20_isc_teor_proximidade_pct",
      output: "isc_teor_proximidade_pct",
      formula_expr: "100 - abs(tl_delta_projeto) * 10",
      vars: [{ campo: "tl_delta_projeto", descricao: "Delta projeto (#3)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Score 0-100 (100 = teor perfeito vs projeto) — indicador " +
        "interno de proximidade ao teor de projeto. Não é critério " +
        "normativo.",
    },
    // #76 — Classificação final (1=A, 2=B, 3=C, indicador interno)
    {
      id: "FE20_isc_classificacao_final",
      output: "isc_classificacao_final",
      formula_expr:
        "isc_status_contrato_global == 1 ? 1 : (isc_indice_qualidade >= 3 ? 2 : 3)",
      vars: [
        { campo: "isc_status_contrato_global", descricao: "Status contrato (#67)" },
        { campo: "isc_indice_qualidade", descricao: "Índice (#69)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "1=A (contrato aprovado), 2=B (condicional), 3=C (reprovado) — " +
        "classificação interna combinando o status contratual (R7, " +
        "normativo) com o índice de qualidade interno (#69). O gate " +
        "normativo real é `isc_status_contrato_global`; esta " +
        "classificação é só um resumo interno para triagem/exibição.",
    },
    // #77 — Status reprovado
    {
      id: "FE20_isc_status_reprovado",
      output: "isc_status_reprovado",
      formula_expr: "isc_valida_global == 0 ? 1 : 0",
      vars: [{ campo: "isc_valida_global", descricao: "Valida global (#68)" }],
      norma: "indicador interno (não normativo)",
    },
    // #78 — Delta estabilidade média %
    {
      id: "FE20_isc_delta_estabilidade_media_pct",
      output: "isc_delta_estabilidade_media_pct",
      formula_expr: "ms_estabilidade_range / ms_estabilidade_media * 100",
      vars: [
        { campo: "ms_estabilidade_range", descricao: "Range estabilidade" },
        { campo: "ms_estabilidade_media", descricao: "Média estabilidade" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota: "Mesma expressão de ms_estabilidade_desvio_pct (duplicata).",
    },
    // #79 — Delta fluxo %
    {
      id: "FE20_isc_delta_fluxo_pct",
      output: "isc_delta_fluxo_pct",
      formula_expr: "ms_fluxo_range / ms_fluxo_media * 100",
      vars: [
        { campo: "ms_fluxo_range", descricao: "Range fluxo" },
        { campo: "ms_fluxo_media", descricao: "Média fluxo" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    // #80 — Delta densidade %
    {
      id: "FE20_isc_delta_densidade_pct",
      output: "isc_delta_densidade_pct",
      formula_expr: "ms_densidade_bulk_range / ms_densidade_bulk_media * 100",
      vars: [
        { campo: "ms_densidade_bulk_range", descricao: "Range densidade" },
        { campo: "ms_densidade_bulk_media", descricao: "Média densidade" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    // #81 — CV estabilidade [DEDUZIDA]
    {
      id: "FE20_isc_estabilidade_amplitude",
      output: "isc_estabilidade_amplitude",
      formula_expr: "ms_estabilidade_range / ms_estabilidade_media",
      vars: [
        { campo: "ms_estabilidade_range", descricao: "Range" },
        { campo: "ms_estabilidade_media", descricao: "Média" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota:
        "Amplitude relativa (range/média) — renomeada de *_cv por ser nome " +
        "indevido: CV = desvio-padrão/média, e este campo só calcula médias." +
        "<0.1 aceitável.",
    },
    // #82 — Status amplitude
    {
      id: "FE20_isc_estabilidade_status_cv",
      output: "isc_estabilidade_status_cv",
      formula_expr: "isc_estabilidade_amplitude <= 0.1 ? 1 : 0",
      vars: [{ campo: "isc_estabilidade_amplitude", descricao: "Amplitude relativa (#81)" }],
      norma: "indicador interno (não normativo)",
      nota: "Amplitude relativa ≤ 0,10. Critério interno, sem base na DNIT 447/2024-ME.",
    },
    // #83 — Faixa status (0-4)
    {
      id: "FE20_isc_faixa_status",
      output: "isc_faixa_status",
      formula_expr:
        "vol_status_vv + vol_status_vam + vol_status_pbf + vol_status_gc",
      vars: [
        { campo: "vol_status_vv", descricao: "Status Vv" },
        { campo: "vol_status_vam", descricao: "Status VAM" },
        { campo: "vol_status_pbf", descricao: "Status PBF" },
        { campo: "vol_status_gc", descricao: "Status GC" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    // #84 — Marshall global score (0-2)
    {
      id: "FE20_isc_marshall_global",
      output: "isc_marshall_global",
      formula_expr: "ms_status_estabilidade + ms_status_fluxo",
      vars: [
        { campo: "ms_status_estabilidade", descricao: "Status estabilidade" },
        { campo: "ms_status_fluxo", descricao: "Status fluxo" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    // #85 — Teor global score (0-2)
    {
      id: "FE20_isc_teor_global",
      output: "isc_teor_global",
      formula_expr: "tl_status_contrato + tl_teor_classificacao",
      vars: [
        { campo: "tl_status_contrato", descricao: "Status contrato R7" },
        { campo: "tl_teor_classificacao", descricao: "Classificação faixa" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
  ],
  // --------------------------------------------------------------------------
  // outputs_principais (T-40.B Phase 2c — 2026-08-05)
  // --------------------------------------------------------------------------
  // Indicadores exibidos no topo da GradeSidebar — reflexo direto do
  // "status global" Marshall + volumetria. Demais outputs (ISC detalhado,
  // granulometria, teor de ligante) permanecem visíveis na grade.
  // --------------------------------------------------------------------------
  outputs_principais: [
    "ms_status_estabilidade", // Status estabilidade R7 (0/1) — porta aceitação.
    "vol_vam", // VAM (%) — critério volumétrico primário (≥13/14%).
    "isc_status_contrato_global", // Status global binário (0/1) — validação.
  ],
  // --------------------------------------------------------------------------
  // abas (T-40.B Phase 2 — 2026-08-09) — 5 abas espelham o fluxo de trabalho
  // laboratorial: Teor → Granulometria → Marshall → Rice+Volumetria → ISC.
  //
  // Atributos de identificação (usina, placa, ligante, etc.) aparecem na Aba 1
  // (Teor de Ligante) — modelo Excel: operador preenche identificação + teor na
  // primeira tela. Mesma convenção de FE02 (campos comuns na aba inicial).
  // --------------------------------------------------------------------------
  abas: [
    {
      id: "teor_ligante",
      label: "Teor de Ligante",
      campos: [
        // Identificação (apenas nesta aba — não duplicada nas demais).
        "usina",
        "placa",
        "ligante",
        "metodo_teor",
        "faixa_granulometrica",
        "teor_projeto",
        "temperatura_ensaio",
        "camada",
        "tmn_mm",
        // Inputs + outputs Teor de Ligante.
        "tl_m14",
        "tl_m16",
        "tl_agua",
        "tl_filer",
        "tl_m20",
        "tl_fator_corr_rotarex",
        "tl_teor_bruto",
        "tl_teor_corrigido",
        "tl_delta_projeto",
        "tl_status_contrato",
        "tl_teor_classificacao",
        "tl_massa_perda_pct",
        "tl_perda_classificacao",
        "tl_razao_umidade_seco",
        "tl_filer_betume_ratio",
        "tl_status_filer_betume",
        "tl_teor_status_global",
        "tl_valida",
      ],
    },
    {
      id: "granulometria",
      label: "Granulometria",
      campos: [
        "gr_tabela",
        "gr_projeto",
        ...SERIE_031.map((r) => `gr_passando_${r}`),
        ...SERIE_031.map((r) => `gr_proj_passando_${r}`),
        ...SERIE_031.flatMap((r) => [`gr_ft_min_${r}`, `gr_ft_max_${r}`]),
        "gr_passante_max",
        "gr_passante_min",
        "gr_passante_range",
        "gr_pct_material_fino",
        "gr_pct_agregado_graudo",
        "gr_status_faixa",
      ],
    },
    {
      id: "marshall",
      label: "Marshall",
      campos: [
        "ms_cp_tabela",
        "ms_volume_cp",
        "ms_cp1_densidade_bulk",
        "ms_cp2_densidade_bulk",
        "ms_cp3_densidade_bulk",
        "ms_cp1_absorcao_pct",
        "ms_cp2_absorcao_pct",
        "ms_cp3_absorcao_pct",
        "ms_absorcao_status",
        "ms_cp1_estabilidade_corrigida",
        "ms_cp2_estabilidade_corrigida",
        "ms_cp3_estabilidade_corrigida",
        "ms_cp1_espessura_status",
        "ms_cp2_espessura_status",
        "ms_cp3_espessura_status",
        "ms_estabilidade_media",
        "ms_estabilidade_min",
        "ms_estabilidade_max",
        "ms_estabilidade_range",
        "ms_estabilidade_desvio_pct",
        "ms_fluxo_media",
        "ms_fluxo_min",
        "ms_fluxo_max",
        "ms_fluxo_range",
        "ms_densidade_bulk_media",
        "ms_densidade_bulk_min",
        "ms_densidade_bulk_max",
        "ms_densidade_bulk_range",
        "ms_status_gmb_grupo",
        "ms_status_estabilidade",
        "ms_status_fluxo",
        "ms_razao_estabilidade_fluxo",
        "ms_valida_global",
        "rt_tabela",
        "rt_media",
        "rt_status",
      ],
    },
    {
      id: "rice_volumetria",
      label: "Rice + Volumetria",
      campos: [
        "rice_gmm",
        "gs_agregado",
        "gb_ligante",
        "rice_gmb_referencia",
        "gmb_projeto",
        "rice_densidade_maxima_kgm3",
        "rice_faixa_gmm_valida",
        "vol_gse",
        "vol_pba",
        "vol_pbe",
        "vol_vv",
        "vol_vam",
        "vol_pbf",
        "vol_grau_compactacao",
        "vol_status_vv",
        "vol_status_vam",
        "vol_status_pbf",
        "vol_status_gc",
        "rice_status_correlacao",
        "vol_classificacao",
        "rice_gmm_kgm3_status",
        "vol_vv_faixa_qualitativa",
        "vol_status_global",
      ],
    },
    {
      id: "isc_classificacao",
      label: "ISC / Classificação",
      campos: [
        "isc_estabilidade_classificacao",
        "isc_fluxo_classificacao",
        "isc_vv_classificacao",
        "isc_vam_classificacao",
        "isc_pbf_classificacao",
        "isc_teor_classificacao",
        "isc_status_contrato_global",
        "isc_valida_global",
        "isc_indice_qualidade",
        "isc_status_geral",
        "isc_marshall_score",
        "isc_volumetria_score",
        "isc_estabilidade_especifica",
        "isc_teor_proximidade_pct",
        "isc_classificacao_final",
        "isc_status_reprovado",
        "isc_delta_estabilidade_media_pct",
        "isc_delta_fluxo_pct",
        "isc_delta_densidade_pct",
        "isc_estabilidade_amplitude",
        "isc_estabilidade_status_cv",
        "isc_faixa_status",
        "isc_marshall_global",
        "isc_teor_global",
      ],
    },
  ],
  variantes: FE20_VARIANTES,
});
