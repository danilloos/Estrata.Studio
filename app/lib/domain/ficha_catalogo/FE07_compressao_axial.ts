/**
 * FE07 — Resistência à Compressão Axial de CPs Cilíndricos (T-67).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §5.1 —
 * "FE07 | concreto | Compressão Axial CP Cilíndricos | ABNT NBR 5739".
 * Norma secundária DNER-ME 201/94 (material estabilizado).
 *
 * Método: ABNT NBR 5739:2018 (ver a nota do fator de correção abaixo).
 *
 * Segunda FE de `familia: concreto_portland` (ver FE08 para a primeira —
 * a nota sobre escopo "1 exemplar = 1 ficha" e fctMk,est estatístico
 * fora de escopo se aplica aqui igualmente).
 *
 * Citação vigente (T-182): fator de correção h/d (ABNT NBR 5739:2018,
 * Tabela 2); exemplar = maior dos 2 CP (ABNT NBR 12655:2022).
 *
 * **Fator de correção h/d (ABNT NBR 5739:2018, Tabela 2)**: CPs cilíndricos
 * com relação altura/diâmetro ≠ 2 (padrão) precisam de correção. O fator
 * vem de um polinômio de 4º grau (h/d de 1,00 a 2,00)
 * com coeficientes -0,213333 / 1,493333 / -3,906667 / 4,606667 / -1,120000.
 * Aqui o polinômio é avaliado **diretamente** (`_safe_eval` suporta
 * `**`/`round`) em vez de usar uma tabela de 101 linhas (passo 0,01).
 * São ~14 fórmulas de engenharia (7 por CP × 2 CPs).
 *
 * Quando `material = "estabilizado"` (DNER-ME 201/94), o fator de
 * correção é sempre 1 (sem correção h/d).
 */

import { CLASSES_CIMENTO, EXPR_COEFICIENTE_S, EXPR_ESPERADA, ROTULO_CIMENTO } from "@/lib/domain/concreto/curva_resistencia";
import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

// T-187 Task 13 — SPECS §Qualidade-Formulas-R3 §7 (Ruling R3-6).
// Validações leem `all_values` (entradas + aliases `fc_cpN_*` da tabela;
// outputs calculados NÃO entram), por isso h/d é recalculado aqui.
const HD_MIN = 1.0;
const HD_MAX = 2.06;

/** ABNT NBR 5739:2018 Tab. 1 — idade de ensaio (dias) → tolerância (horas). */
const TOLERANCIA_IDADE_H: Readonly<Record<number, number>> = {
  1: 0.5,
  3: 2,
  7: 6,
  28: 24,
  63: 36,
  91: 48,
};
const HORAS_POR_DIA = 24;
const MS_POR_HORA = 3_600_000;

function numeroOuNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** h/d fora de [1,00; 2,06] em algum CP preenchido (CP incompleto passa). */
function hdDentroDaFaixa(all: Readonly<Record<string, unknown>>): boolean {
  if (all.material === "estabilizado") return true; // fator sempre 1 (DNER-ME 201/94)
  return ["cp1", "cp2"].every((cp) => {
    const h = numeroOuNull(all[`fc_${cp}_altura_cm`]);
    const d = numeroOuNull(all[`fc_${cp}_diametro_cm`]);
    if (h === null || d === null || d === 0) return true;
    const hd = h / d;
    return hd >= HD_MIN && hd <= HD_MAX;
  });
}

/** Ruptura dentro da tolerância da Tab. 1; datas ausentes/ilegíveis ou idade fora da lista passam. */
function idadeDentroDaTolerancia(
  all: Readonly<Record<string, unknown>>,
  dataRuptura: unknown
): boolean {
  const idade = numeroOuNull(all.idade_dias);
  if (idade === null) return true;
  const tolH = TOLERANCIA_IDADE_H[idade];
  if (tolH === undefined) return true;
  if (typeof dataRuptura !== "string" || typeof all.data_moldagem !== "string") return true;
  const fim = Date.parse(dataRuptura);
  const ini = Date.parse(all.data_moldagem);
  if (Number.isNaN(fim) || Number.isNaN(ini)) return true;
  const horas = (fim - ini) / MS_POR_HORA;
  return Math.abs(horas - idade * HORAS_POR_DIA) <= tolH;
}

export const FE07_COMPRESSAO_AXIAL: FichaSpec = comFaixas({
  fe_code: "FE07",
  familia: "concreto_portland",
  titulo: "Resistência à Compressão Axial de CPs Cilíndricos",
  norma_principal:
    "ABNT NBR 5739:2018 (concreto); DNER-ME 201/94 (somente solo-cimento)",
  descricao_brief:
    "Tensão de ruptura à compressão em corpos de prova cilíndricos, com " +
    "correção por relação altura/diâmetro (ABNT NBR 5739:2018, Tabela 2) " +
    "quando fora do padrão 2:1.",
  regras_r: [],
  atributos: [
    {
      name: "material",
      label: "Material",
      tipo: "select",
      required: true,
      default: "concreto",
      options: [
        { value: "concreto", label: "Concreto (ABNT NBR 5739:2018)" },
        { value: "estabilizado", label: "Estabilizado (DNER-ME 201/94)" },
      ],
      tooltip:
        "Material estabilizado (solo-cimento etc.) não recebe correção " +
        "h/d — fator sempre 1 (DNER-ME 201/94; conferir " +
        "íntegra a ausência de correção h/d). Solo-cimento: RCS 7 d ≥ 2,1 " +
        "MPa quando o projeto é empírico (DNIT 143/2025-ES §5.2 b).",
    },
    {
      name: "consumo_cimento_kgm3",
      label: "Consumo de cimento (kg/m³)",
      tipo: "number",
      required: false,
      min: 0,
      unidade: "kg/m³",
    },
    {
      name: "marca_tipo_cimento",
      label: "Marca / tipo-classe do cimento",
      tipo: "text",
      required: false,
    },
    {
      name: "classe_cimento",
      label: "Endurecimento do cimento",
      tipo: "select",
      required: false,
      options: CLASSES_CIMENTO.map((value) => ({ value, label: ROTULO_CIMENTO[value] })),
      tooltip: "Muda a resistência esperada antes de 28 dias. Em branco, vale o cimento normal.",
    },
    {
      name: "descricao_material_estabilizado",
      label: "Descrição do material estabilizado",
      tipo: "text",
      required: false,
      tooltip: "Preencher só quando material = Estabilizado.",
    },
    {
      name: "teor_cimento_estabilizado_pct",
      label: "Teor de cimento do material estabilizado (%)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      unidade: "%",
    },
    {
      name: "fck_projeto_mpa",
      label: "fck de projeto (MPa)",
      tipo: "number",
      required: true,
      min: 0,
      unidade: "MPa",
      tooltip: "Resistência característica à compressão definida no projeto.",
    },
    {
      name: "classe_prensa",
      label: "Classe da prensa",
      tipo: "select",
      required: false,
      options: [
        { value: "1", label: "Classe 1" },
        { value: "2", label: "Classe 2" },
        { value: "3", label: "Classe 3" },
      ],
      tooltip: "NBR 5739:2018 §4 — classe da máquina de ensaio",
    },
    {
      name: "tipo_capeamento",
      label: "Tipo de capeamento",
      tipo: "select",
      required: false,
      options: [
        { value: "enxofre", label: "Enxofre" },
        { value: "neoprene", label: "Neoprene (almofada)" },
        { value: "retificado", label: "Retificado" },
        { value: "pasta_cimento", label: "Pasta de cimento" },
        { value: "outro", label: "Outro" },
      ],
      tooltip: "NBR 5739:2018 §6 — preparo das bases do corpo de prova",
    },
  ],
  resultado_bruto: [
    {
      name: "idade_dias",
      label: "Idade do concreto (dias)",
      tipo: "number",
      required: true,
      min: 0,
      unidade: "dias",
      tooltip:
        "Tolerância da idade (ABNT NBR 5739:2018, Tabela 1): 24 h ± 0,5 h; " +
        "3 d ± 2 h; 7 d ± 6 h; 28 d ± 24 h; 63 d ± 36 h; 91 d ± 48 h.",
    },
    {
      name: "data_moldagem",
      label: "Data da moldagem",
      tipo: "date",
      required: true,
    },
    {
      name: "data_ruptura",
      label: "Data da ruptura",
      tipo: "date",
      required: true,
      validations: [
        {
          tipo: "logic",
          severidade: "alerta",
          mensagem:
            "Idade de ruptura fora da tolerância da ABNT NBR 5739:2018 Tab. 1 " +
            "(1 d ± 0,5 h; 3 d ± 2 h; 7 d ± 6 h; 28 d ± 24 h; 63 d ± 36 h; 91 d ± 48 h).",
          regra: ({ value, all_values }) => idadeDentroDaTolerancia(all_values, value),
        },
      ],
    },
    {
      name: "abatimento_medido_mm",
      label: "Abatimento medido (mm)",
      tipo: "number",
      required: false,
      min: 0,
      unidade: "mm",
    },
    {
      name: "fc_tabela",
      label: "CP1/CP2 — carga e dimensões",
      tipo: "table_replicates",
      required: true,
      tooltip:
        "Carga de ruptura (kgf), diâmetro e altura (cm) de cada um dos " +
        "2 corpos de prova do exemplar.",
      tooltip_long:
        "ABNT NBR 12655:2022 (6.2.2): o exemplar é o maior dos 2 CP; " +
        "correção h/d pela ABNT NBR 5739:2018, Tabela 2. Testemunhos " +
        "extraídos seguem a ABNT NBR 7680-1:2015 (k1–k4), não esta tabela " +
        "→ ficha própria na T-185.",
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "h/d fora de 1,00–2,06: o fator de correção da Tab. 2 não se aplica",
          regra: ({ all_values }) => hdDentroDaFaixa(all_values),
        },
      ],
      tableConfig: {
        cols: ["cp1", "cp2"],
        rows: ["carga_kgf", "diametro_cm", "altura_cm"],
        aliasPrefix: "fc",
        rowLabels: { carga_kgf: "Carga de ruptura (kgf)", diametro_cm: "Diâmetro (cm)", altura_cm: "Altura (cm)" },
      },
    },
  ],
  formulas: [
    // --- CP1 ---
    {
      id: "fc_cp1_relacao_hd",
      output: "fc_cp1_relacao_hd",
      formula_tex: "(h/d)_{cp1} = h_{cp1} / d_{cp1}",
      formula_expr: "fc_cp1_altura_cm / fc_cp1_diametro_cm",
      vars: [
        { campo: "fc_cp1_altura_cm", descricao: "Altura CP1 (cm)" },
        { campo: "fc_cp1_diametro_cm", descricao: "Diâmetro CP1 (cm)" },
      ],
      norma: "ABNT NBR 5739:2018",
    },
    {
      id: "fc_cp1_fator_correcao",
      output: "fc_cp1_fator_correcao",
      formula_tex:
        "\\text{fc}_{cp1} = -0{,}213333x^4+1{,}493333x^3-3{,}906667x^2+4{,}606667x-1{,}12",
      formula_expr:
        'material == "estabilizado" ? 1 : round((-0.213333 * fc_cp1_relacao_hd ** 4 + 1.493333 * fc_cp1_relacao_hd ** 3 - 3.906667 * fc_cp1_relacao_hd ** 2 + 4.606667 * fc_cp1_relacao_hd - 1.12) * 100) / 100',
      vars: [
        { campo: "material", descricao: "Tipo de material (concreto/estabilizado)" },
        { campo: "fc_cp1_relacao_hd", descricao: "Relação h/d do CP1" },
      ],
      norma: "ABNT NBR 5739:2018 (Tabela 2)",
      nota:
        "O polinômio reproduz os 5 valores da Tabela 2 da " +
        "NBR 5739:2018 (2,00 → 1,00; 1,75 → 0,98; 1,50 → 0,96; 1,25 → " +
        "0,93; 1,00 → 0,86). A NBR 7680-1:2015 trata " +
        "testemunhos (k1–k4), não esta tabela. Entre os nós " +
        "difere até 0,012 da interpolação linear (h/d ≈ 1,10): conferir " +
        "íntegra da NBR 5739:2018. Sem correção para 1,94 ≤ h/d ≤ 2,06. " +
        "Estabilizado: fator 1 (DNER-ME 201/94, conferir íntegra).",
    },
    {
      id: "fc_cp1_area_cm2",
      output: "fc_cp1_area_cm2",
      formula_tex: "A_{cp1} = \\pi (d_{cp1}/2)^2",
      formula_expr: "3.1416 * (fc_cp1_diametro_cm / 2) ** 2",
      vars: [{ campo: "fc_cp1_diametro_cm", descricao: "Diâmetro CP1 (cm)" }],
      norma: "ABNT NBR 5739:2018",
    },
    {
      id: "fc_cp1_tensao_mpa",
      output: "fc_cp1_tensao_mpa",
      formula_tex:
        "\\sigma_{cp1} = \\dfrac{P_{cp1} \\times 9{,}80665}{A_{cp1} \\times 100}",
      formula_expr: "fc_cp1_carga_kgf * 9.80665 / (fc_cp1_area_cm2 * 100)",
      vars: [
        { campo: "fc_cp1_carga_kgf", descricao: "Carga de ruptura CP1 (kgf)" },
        { campo: "fc_cp1_area_cm2", descricao: "Área CP1 (cm²)" },
      ],
      norma: "ABNT NBR 5739:2018",
      nota:
        "kgf para N (× 9,80665) e cm² para mm² (× 100): N/mm² = MPa. A " +
        "versão anterior dividia por 9,8067 e superestimava fc em 3,98 %.",
    },
    {
      id: "fc_cp1_tensao_corrigida_mpa",
      output: "fc_cp1_tensao_corrigida_mpa",
      formula_tex: "\\sigma^{corr}_{cp1} = \\sigma_{cp1} \\times \\text{fc}_{cp1}",
      formula_expr: "fc_cp1_tensao_mpa * fc_cp1_fator_correcao",
      vars: [
        { campo: "fc_cp1_tensao_mpa", descricao: "Tensão bruta CP1 (MPa)" },
        { campo: "fc_cp1_fator_correcao", descricao: "Fator de correção h/d CP1" },
      ],
      norma: "ABNT NBR 5739:2018 (Tabela 2)",
    },
    // --- CP2 ---
    {
      id: "fc_cp2_relacao_hd",
      output: "fc_cp2_relacao_hd",
      formula_expr: "fc_cp2_altura_cm / fc_cp2_diametro_cm",
      vars: [
        { campo: "fc_cp2_altura_cm", descricao: "Altura CP2 (cm)" },
        { campo: "fc_cp2_diametro_cm", descricao: "Diâmetro CP2 (cm)" },
      ],
      norma: "ABNT NBR 5739:2018",
    },
    {
      id: "fc_cp2_fator_correcao",
      output: "fc_cp2_fator_correcao",
      formula_expr:
        'material == "estabilizado" ? 1 : round((-0.213333 * fc_cp2_relacao_hd ** 4 + 1.493333 * fc_cp2_relacao_hd ** 3 - 3.906667 * fc_cp2_relacao_hd ** 2 + 4.606667 * fc_cp2_relacao_hd - 1.12) * 100) / 100',
      vars: [
        { campo: "material", descricao: "Tipo de material (concreto/estabilizado)" },
        { campo: "fc_cp2_relacao_hd", descricao: "Relação h/d do CP2" },
      ],
      norma: "ABNT NBR 5739:2018 (Tabela 2)",
      nota:
        "O polinômio reproduz os 5 valores da Tabela 2 da " +
        "NBR 5739:2018 (2,00 → 1,00; 1,75 → 0,98; 1,50 → 0,96; 1,25 → " +
        "0,93; 1,00 → 0,86). A NBR 7680-1:2015 trata " +
        "testemunhos (k1–k4), não esta tabela. Entre os nós " +
        "difere até 0,012 da interpolação linear (h/d ≈ 1,10): conferir " +
        "íntegra da NBR 5739:2018. Sem correção para 1,94 ≤ h/d ≤ 2,06. " +
        "Estabilizado: fator 1 (DNER-ME 201/94, conferir íntegra).",
    },
    {
      id: "fc_cp2_area_cm2",
      output: "fc_cp2_area_cm2",
      formula_expr: "3.1416 * (fc_cp2_diametro_cm / 2) ** 2",
      vars: [{ campo: "fc_cp2_diametro_cm", descricao: "Diâmetro CP2 (cm)" }],
      norma: "ABNT NBR 5739:2018",
    },
    {
      id: "fc_cp2_tensao_mpa",
      output: "fc_cp2_tensao_mpa",
      formula_tex:
        "\\sigma_{cp2} = \\dfrac{P_{cp2} \\times 9{,}80665}{A_{cp2} \\times 100}",
      formula_expr: "fc_cp2_carga_kgf * 9.80665 / (fc_cp2_area_cm2 * 100)",
      vars: [
        { campo: "fc_cp2_carga_kgf", descricao: "Carga de ruptura CP2 (kgf)" },
        { campo: "fc_cp2_area_cm2", descricao: "Área CP2 (cm²)" },
      ],
      norma: "ABNT NBR 5739:2018",
      nota:
        "kgf para N (× 9,80665) e cm² para mm² (× 100): N/mm² = MPa. A " +
        "versão anterior dividia por 9,8067 e superestimava fc em 3,98 %.",
    },
    {
      id: "fc_cp2_tensao_corrigida_mpa",
      output: "fc_cp2_tensao_corrigida_mpa",
      formula_expr: "fc_cp2_tensao_mpa * fc_cp2_fator_correcao",
      vars: [
        { campo: "fc_cp2_tensao_mpa", descricao: "Tensão bruta CP2 (MPa)" },
        { campo: "fc_cp2_fator_correcao", descricao: "Fator de correção h/d CP2" },
      ],
      norma: "ABNT NBR 5739:2018 (Tabela 2)",
    },
    // --- Agregado do exemplar ---
    {
      id: "fc_tensao_adotada_mpa",
      output: "fc_tensao_adotada_mpa",
      label: "Resistência à compressão adotada (MPa)",
      formula_tex: "\\sigma_{adotada} = \\max(\\sigma^{corr}_{cp1}, \\sigma^{corr}_{cp2})",
      formula_expr: "max(fc_cp1_tensao_corrigida_mpa, fc_cp2_tensao_corrigida_mpa)",
      vars: [
        { campo: "fc_cp1_tensao_corrigida_mpa", descricao: "Tensão corrigida CP1 (MPa)" },
        { campo: "fc_cp2_tensao_corrigida_mpa", descricao: "Tensão corrigida CP2 (MPa)" },
      ],
      norma: "ABNT NBR 12655:2022",
      nota:
        "Maior dos 2 CPs do exemplar. " +
        "Exemplar = maior dos 2 CP (ABNT NBR 12655:2022, 6.2.2).",
    },
    {
      id: "fc_coeficiente_s",
      output: "fc_coeficiente_s",
      label: "Coeficiente da curva de resistência",
      formula_expr: EXPR_COEFICIENTE_S,
      vars: [
        { campo: "classe_cimento", descricao: "Endurecimento do cimento (em branco: normal)" },
        { campo: "fck_projeto_mpa", descricao: "fck de projeto (MPa)" },
      ],
      norma: "Eurocode 2:2023 e fib Model Code 2020 (conferir íntegra)",
      nota: "Muda com o fck e com o cimento. Valores lidos em Boni e Helene (IBRACON 2024).",
    },
    {
      id: "fc_esperada_mpa",
      output: "fc_esperada_mpa",
      label: "Resistência esperada na idade (MPa)",
      formula_tex: "f_c(t) = f_{ck} \\cdot e^{s\\left(1-\\sqrt{28/t}\\right)}",
      formula_expr: EXPR_ESPERADA,
      vars: [
        { campo: "fck_projeto_mpa", descricao: "fck de projeto (MPa)" },
        { campo: "idade_dias", descricao: "Idade do concreto (dias)" },
        { campo: "fc_coeficiente_s", descricao: "Coeficiente da curva" },
        { campo: "material", descricao: "Tipo de material (concreto/estabilizado)" },
      ],
      norma: "Eurocode 2:2023 e fib Model Code 2020 (conferir íntegra)",
      nota:
        "De 28 dias em diante vale o fck inteiro. Antes de 28 dias é alerta: a aceitação do lote continua aos 28 dias. " +
        "Material estabilizado: vale a resistência de projeto em qualquer idade.",
    },
    {
      id: "fck_atendido",
      output: "fck_atendido",
      label: "Atende à resistência esperada na idade",
      formula_expr: "round(fc_tensao_adotada_mpa * 10) / 10 >= fc_esperada_mpa ? 1 : 0",
      vars: [
        { campo: "fc_tensao_adotada_mpa", descricao: "Tensão adotada do exemplar (MPa)" },
        { campo: "fc_esperada_mpa", descricao: "Resistência esperada na idade (MPa)" },
      ],
      norma: "ABNT NBR 12655:2022",
      nota:
        "Aos 28 dias compara com o fck de projeto; antes, com a curva de resistência no tempo. " +
        "Flag do EXEMPLAR. Equivale ao fck,est da amostragem total (cada " +
        "betonada é um lote). Em amostragem parcial o fck,est do lote " +
        "(n ≥ 6 exemplares, política do cliente, concreto 06) fica fora desta FE. " +
        "Corrigido em 2026-10 (T-187) — antes: fc sem arredondar " +
        "(fc >= fck). Agora fc arredondada a 0,1 MPa (3 algarismos " +
        "significativos, como no laudo; SPECS §Qualidade-Formulas-R3 §7, " +
        "Ruling R3-6).",
    },
  ],
  outputs_principais: [
    "fc_tensao_adotada_mpa",
    "fc_esperada_mpa",
    "fck_atendido",
  ],
});
