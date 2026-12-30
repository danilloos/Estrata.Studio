/**
 * FE08 — Resistência à Tração na Flexão de CPs Prismáticos (T-67).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §5.1 —
 * "FE08 | concreto | Tração Flexão CP Prismáticos | ABNT NBR 12131".
 * A norma citada na doc-escopo (NBR 12131) diverge da NBR 12142 — tratado
 * como erro de digitação na doc-escopo; **NBR 12142** é a fonte usada aqui.
 *
 * Citação vigente (T-182): ABNT NBR 12142:2010 (método); DNIT 049/2013-ES
 * §7.2.2 (exemplar) e §7.4.1.1 (fctMk,est).
 *
 * Método: ABNT NBR 12142:2010 (20 fórmulas).
 *
 * Primeira FE de `familia: concreto_portland` (T-37 reservou a família,
 * ficava vazia). Controle da resistência: o ensaio de tração na flexão é o
 * CONTROLE OFICIAL desta especificação, não a compressão. Abatimento: faixa
 * mín./máx. do traço aprovado (SPECS §Qualidade-Formulas-R3 R3-5).
 *
 * **Escopo desta ficha = 1 exemplar (par de CPs, mesma betonada)**, igual
 * à granularidade das demais FEs (1 registro = 1 evento de ensaio). O
 * DNIT 049/2013-ES §7.2.2.2 exige no mínimo 32 exemplares por trecho de 5.000 m² —
 * a resistência característica ESTATÍSTICA do lote (fctMk,est, item
 * §8.4.1.1, com coeficiente k de Student em função de n) agrega N
 * registros desta ficha e fica FORA de escopo aqui (métrica de lote,
 * não de ensaio individual) — mesma decisão de T-32 (FP agregado em
 * `lib/domain/fator-pagamento/`, não em cada ficha).
 *
 * **5 fórmulas** (1 par de CPs por ficha: 2 fórmulas/CP
 * + 1 de seleção do máximo):
 *   #1/#2 tf_cpN_tensao_mpa = (carga_kgf × 9,80665 × vão_livre_mm) /
 *         (largura_mm × altura_mm²)             ABNT NBR 12142
 *   #3    tf_tensao_adotada_mpa = MAX(cp1, cp2)  (maior dos 2 CPs)
 *   #4    fctm_atendido = tensao_adotada ≥ fctm_projeto
 *         (simplificado ao nível do exemplar — condição de lote real
 *         usa fctMk,est, fora de escopo — ver acima)
 *   #5    abatimento_conforme = medido dentro de [mín, máx] do traço aprovado
 *         (política do cliente, concreto 03/concreto 08; antes ≤ 60 mm fixo — T-187)
 *
 * **vão_livre_mm — RESOLVIDO na revisão normativa de 2026-08-29.** O
 * valor "3600" do modelo anterior era fisicamente impossível para o
 * ensaio. A ABNT NBR 12142 define viga simplesmente apoiada com duas
 * forças concentradas **nos terços do vão**, sendo o vão entre apoios
 * igual a 3× a dimensão da seção transversal (L = 3d): para o CP
 * prismático 150×150×500 mm (moldagem ABNT
 * NBR 5738), L = **450 mm**. O 3600 era erro de extração (merge de
 * células). Campo segue obrigatório e editável (o operador confere o
 * equipamento), mas agora com `default: 450` + validação de faixa
 * 300–1350 mm (ABNT NBR 5738:2015 Tab. 1: vão = 3 × aresta), que cobre
 * os prismas de 100, 150, 250 e 450 mm (revisão T-182, 2026-10; antes
 * 250–700 mm, com alerta falso a 750 mm).
 *
 * **Nota sobre a fórmula**: o carregamento nos terços do vão é o ensaio
 * de **4 pontos**; por isso a tensão é `f = F·L / (b·d²)` (e não
 * `3F·L / (2b·d²)`, que seria flexão em 3 pontos). A fórmula do
 * catálogo já estava correta — a descrição textual é que dizia "3
 * pontos" e foi corrigida.
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

export const FE08_TRACAO_FLEXAO: FichaSpec = comFaixas({
  fe_code: "FE08",
  familia: "concreto_portland",
  titulo: "Resistência à Tração na Flexão de CPs Prismáticos",
  norma_principal: "ABNT NBR 12142:2010",
  descricao_brief:
    "Controle de resistência à tração na flexão (DNIT 049/2013-ES " +
    "§7.2.2; política do cliente, concreto 08). Tensão de ruptura em prismas, " +
    "carregamento nos terços do vão (4 pontos, ABNT NBR 12142:2010); " +
    "tensão adotada = maior valor entre os 2 CP do exemplar.",
  regras_r: [],
  atributos: [
    {
      name: "consumo_cimento_kgm3",
      label: "Consumo de cimento (kg/m³)",
      tipo: "number",
      required: true,
      min: 0,
      unidade: "kg/m³",
      tooltip:
        "DNIT 049/2013-ES §5.1.10 b: consumo mínimo de cimento 350 kg/m³.",
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem:
            "DNIT 049/2013-ES §5.1.10 b: consumo mínimo de cimento 350 kg/m³.",
          regra: ({ value }) => typeof value !== "number" || value >= 350,
        },
      ],
    },
    {
      name: "marca_tipo_cimento",
      label: "Marca / tipo-classe do cimento",
      tipo: "text",
      required: true,
      placeholder: "Ex.: Votoran CP-II-32",
    },
    {
      name: "abatimento_min_mm",
      label: "Abatimento mínimo do traço (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 250,
      decimals: 0,
      unidade: "mm",
      tooltip: "Faixa do traço aprovado — política do cliente, concreto 03: carga fora da faixa é recusada",
    },
    {
      name: "abatimento_max_mm",
      label: "Abatimento máximo do traço (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 250,
      decimals: 0,
      unidade: "mm",
      tooltip: "Faixa do traço aprovado — política do cliente, concreto 03: carga fora da faixa é recusada",
    },
    {
      name: "brita_empregada",
      label: "Brita empregada",
      tipo: "text",
      required: false,
    },
    {
      name: "aditivo",
      label: "Aditivo",
      tipo: "text",
      required: false,
    },
    {
      name: "fctm_projeto_mpa",
      label: "fctM,k de projeto (MPa)",
      tipo: "number",
      required: true,
      min: 0,
      unidade: "MPa",
      tooltip:
        "DNIT 049/2013-ES §5.1.10 a: resistência característica à tração " +
        "na flexão (fctM,k) definida no projeto.",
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
      tooltip: "DNIT 049/2013-ES §7.2.2.1: idade de controle fixada no projeto.",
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
    },
    {
      name: "abatimento_medido_mm",
      label: "Abatimento medido (mm)",
      tipo: "number",
      required: true,
      min: 0,
      unidade: "mm",
      tooltip:
        "ABNT NBR 16889:2020 (substitui a NBR NM 67:1998), em amostra de " +
        "cada betonada (DNIT 049/2013-ES §7.2.1).",
    },
    {
      name: "vao_livre_mm",
      label: "Vão livre entre apoios (mm)",
      tipo: "number",
      required: true,
      min: 0,
      unidade: "mm",
      default: 450,
      tooltip:
        "ABNT NBR 12142:2010: viga bi-apoiada com duas forças nos terços; " +
        "vão = 3 × a aresta. Vão de ensaio 450 mm para prisma " +
        "150 × 150 × 500 mm e 300 mm para 100 × 100 × 350 mm " +
        "(ABNT NBR 5738:2015, Tabela 1). Confirme o vão real do equipamento.",
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem:
            "Vão livre fora do usual: ABNT NBR 12142:2010 usa L = 3 × aresta " +
            "(ABNT NBR 5738:2015 Tab. 1: 300, 450, 750 ou 1350 mm). " +
            "Confirme o equipamento.",
          regra: ({ value }) =>
            typeof value !== "number" || (value >= 300 && value <= 1350),
        },
      ],
    },
    {
      name: "tf_tabela",
      label: "CP1/CP2 — carga e dimensões",
      tipo: "table_replicates",
      required: true,
      tooltip:
        "Carga de ruptura (kgf), largura e altura (mm) de cada um dos " +
        "2 corpos de prova do exemplar.",
      tooltip_long:
        "DNIT 049/2013-ES §7.2.2.2: a resistência do exemplar é o maior " +
        "dos 2 valores. Carga de ruptura = força total aplicada à viga " +
        "(soma das duas forças nos terços).",
      tableConfig: {
        cols: ["cp1", "cp2"],
        rows: ["carga_kgf", "largura_mm", "altura_mm"],
        rowLabels: { carga_kgf: "Carga de ruptura (kgf)", largura_mm: "Largura (mm)", altura_mm: "Altura (mm)" },
        aliasPrefix: "tf",
      },
    },
  ],
  formulas: [
    {
      id: "tf_cp1_tensao_mpa",
      output: "tf_cp1_tensao_mpa",
      formula_tex:
        "\\sigma_{cp1} = \\dfrac{P \\times 9{,}80665 \\times L}{b \\times h^2}",
      formula_expr:
        "round((tf_cp1_carga_kgf * 9.80665 * vao_livre_mm) / (tf_cp1_largura_mm * tf_cp1_altura_mm ** 2) * 100) / 100",
      vars: [
        { campo: "tf_cp1_carga_kgf", descricao: "Carga de ruptura CP1 (kgf)" },
        { campo: "vao_livre_mm", descricao: "Vão livre entre apoios (mm)" },
        { campo: "tf_cp1_largura_mm", descricao: "Largura CP1 (mm)" },
        { campo: "tf_cp1_altura_mm", descricao: "Altura CP1 (mm)" },
      ],
      norma: "ABNT NBR 12142:2010",
      nota:
        "Fórmula de 4 pontos (cargas nos terços do vão): σ = F·L/(b·d²); " +
        "conferência algébrica e vão pela ABNT NBR 5738:2015 Tabela 1. " +
        "Texto da NBR 12142:2010 não conferido (norma paga): conferir " +
        "íntegra, incluindo arredondamento e ruptura fora do terço médio.",
    },
    {
      id: "tf_cp2_tensao_mpa",
      output: "tf_cp2_tensao_mpa",
      formula_tex:
        "\\sigma_{cp2} = \\dfrac{P \\times 9{,}80665 \\times L}{b \\times h^2}",
      formula_expr:
        "round((tf_cp2_carga_kgf * 9.80665 * vao_livre_mm) / (tf_cp2_largura_mm * tf_cp2_altura_mm ** 2) * 100) / 100",
      vars: [
        { campo: "tf_cp2_carga_kgf", descricao: "Carga de ruptura CP2 (kgf)" },
        { campo: "vao_livre_mm", descricao: "Vão livre entre apoios (mm)" },
        { campo: "tf_cp2_largura_mm", descricao: "Largura CP2 (mm)" },
        { campo: "tf_cp2_altura_mm", descricao: "Altura CP2 (mm)" },
      ],
      norma: "ABNT NBR 12142:2010",
      nota:
        "Fórmula de 4 pontos (cargas nos terços do vão): σ = F·L/(b·d²); " +
        "conferência algébrica e vão pela ABNT NBR 5738:2015 Tabela 1. " +
        "Texto da NBR 12142:2010 não conferido (norma paga): conferir " +
        "íntegra, incluindo arredondamento e ruptura fora do terço médio.",
    },
    {
      id: "tf_tensao_adotada_mpa",
      output: "tf_tensao_adotada_mpa",
      label: "Resistência à tração na flexão adotada (MPa)",
      formula_tex: "\\sigma_{adotada} = \\max(\\sigma_{cp1}, \\sigma_{cp2})",
      formula_expr: "max(tf_cp1_tensao_mpa, tf_cp2_tensao_mpa)",
      vars: [
        { campo: "tf_cp1_tensao_mpa", descricao: "Tensão CP1 (MPa)" },
        { campo: "tf_cp2_tensao_mpa", descricao: "Tensão CP2 (MPa)" },
      ],
      norma: "DNIT 049/2013-ES",
      nota:
        "Maior dos 2 CPs do exemplar. " +
        "Exemplar = maior dos 2 prismas da mesma betonada (DNIT 049/2013-ES " +
        "§7.2.2.2).",
    },
    {
      id: "fctm_atendido",
      output: "fctm_atendido",
      label: "Atende ao fctM,k de projeto",
      formula_expr: "tf_tensao_adotada_mpa >= fctm_projeto_mpa ? 1 : 0",
      vars: [
        { campo: "tf_tensao_adotada_mpa", descricao: "Tensão adotada do exemplar (MPa)" },
        { campo: "fctm_projeto_mpa", descricao: "fctM,k de projeto (MPa)" },
      ],
      norma: "DNIT 049/2013-ES (§7.4.1)",
      nota:
        "Indicador do EXEMPLAR, não é critério de aceitação. A aceitação do " +
        "lote usa fctMk,est = fctM28 − k·s (DNIT 049/2013-ES §7.4.1.1, " +
        "Tabela 1) sobre ≥ 32 exemplares (§7.2.2.2); fora de escopo desta " +
        "FE.",
    },
    {
      id: "abatimento_conforme",
      output: "abatimento_conforme",
      label: "Abatimento dentro da faixa do traço",
      formula_expr:
        "abatimento_medido_mm >= abatimento_min_mm && abatimento_medido_mm <= abatimento_max_mm ? 1 : 0",
      vars: [
        { campo: "abatimento_min_mm", descricao: "Abatimento mínimo do traço (mm)" },
        { campo: "abatimento_max_mm", descricao: "Abatimento máximo do traço (mm)" },
        { campo: "abatimento_medido_mm", descricao: "Abatimento medido (mm)" },
      ],
      norma: "ABNT NBR 16889:2020",
      nota:
        "Corrigido em 2026-10 (T-187) — antes: ≤ 60 mm da DNIT 049/2013-ES " +
        "§5.1.10 d, que é teto do equipamento vibroacabador, não critério de " +
        "aceitação da betonada. Agora a faixa é a do traço aprovado (política do cliente, " +
        "concreto 03/concreto 08: medir toda betonada e recusar carga fora da faixa); " +
        "sem os limites o status sai null (SPECS §Qualidade-Formulas-R3 §6). " +
        "Ensaio de abatimento pela ABNT NBR 16889:2020 (substitui a NBR NM 67).",
    },
  ],
  outputs_principais: [
    "tf_tensao_adotada_mpa",
    "fctm_atendido",
    "abatimento_conforme",
  ],
});
