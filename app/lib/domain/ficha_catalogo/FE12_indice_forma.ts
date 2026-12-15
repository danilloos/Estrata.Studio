/**
 * FE12 — Índice de forma de agregado graúdo com paquímetro (T-232, DNIT 425/2020-ME).
 *
 * Fonte: DNIT 425/2020-ME (norma pública, gov.br).
 *
 * Método: peneirar a amostra seca (DNIT 412-ME) e descartar o que passa na peneira de 9,5 mm e as frações que retêm
 * menos de 5 % em massa; de cada fração restante medir, com paquímetro de 0,1 mm, o comprimento c (maior dimensão) e a
 * espessura e (menor dimensão entre planos paralelos) de Ni partículas:
 *   Ni = 200 ÷ ΣFi × Fi   (eq. 1; Fi = % retido da fração; arredonda ao inteiro mais próximo)
 *   I = c_médio ÷ e_médio dos ~200 grãos   (eq. 2; ao décimo mais próximo)
 * Como cada fração entra com Ni grãos (proporcional ao seu Fi), a média simples de todos os grãos medidos já é a
 * média ponderada da norma (§3.3) — por isso c_médio = Σc ÷ nº de grãos.
 *
 * Limite: a norma não traz; a DNIT 031/2024-ES (p. 6 item c e Tabela da p. 31) pede I ≤ 2,0 pelo paquímetro, "na
 * dosagem", resultado individual. Configurável (`indice_forma`, `lim_forma_max`), default 2,0.
 *
 * Entrada (ruling do dono, 2026-12-03): uma linha por grão (fração, c, e), uma tabela de linhas por fração.
 */
import type { Campo, FichaSpec, Formula } from "./_types";
import { comFaixas } from "./_faixas_campos";

/** Frações da DNIT 425/2020-ME item 4 b (abertura nominal em mm). `row` é o código usado nos nomes de campo. */
export const FE12_FRACOES = [
  { row: "75", mm: 75, rotulo: "75 mm" },
  { row: "63", mm: 63, rotulo: "63 mm" },
  { row: "50", mm: 50, rotulo: "50 mm" },
  { row: "37_5", mm: 37.5, rotulo: "37,5 mm" },
  { row: "25", mm: 25, rotulo: "25 mm" },
  { row: "19", mm: 19, rotulo: "19 mm" },
  { row: "12_5", mm: 12.5, rotulo: "12,5 mm" },
  { row: "9_5", mm: 9.5, rotulo: "9,5 mm" },
] as const;

const NORMA = "DNIT 425/2020-ME";
const MIN_PCT_FRACAO = 5; // frações com menos de 5 % retido são desprezadas (item 6 c)
const GRAOS_TOTAL = 200; // número de partículas do ensaio (item 6 f)

const f = (id: string, output: string, formula_expr: string, vars: Formula["vars"], nota?: string, formula_tex?: string): Formula => ({
  id: `FE12_${id}`,
  output,
  formula_expr,
  vars,
  norma: NORMA,
  ...(nota ? { nota } : {}),
  ...(formula_tex ? { formula_tex } : {}),
});

const soma = (prefixo: string) => FE12_FRACOES.map(({ row }) => `${prefixo}${row}`).join(", ");

const FORMULAS: readonly Formula[] = [
  // Fi efetivo: fração com menos de 5 % retido é desprezada (conta 0).
  ...FE12_FRACOES.map(({ row, rotulo }) =>
    f(`fi_${row}`, `fi_${row}`, `ret_pct_${row} >= ${MIN_PCT_FRACAO} ? ret_pct_${row} : 0`, [{ campo: `ret_pct_${row}`, descricao: `% retido na fração ${rotulo}` }],
      "Fração que retém menos de 5 % em massa é desprezada (item 6 c).")
  ),
  f("soma_fi", "soma_fi_pct", `sum(${soma("fi_")})`, FE12_FRACOES.map(({ row, rotulo }) => ({ campo: `fi_${row}`, descricao: `Fi da fração ${rotulo}` })),
    "ΣFi: soma das porcentagens retidas nas frações ensaiadas.", "\\sum F_i"),
  ...FE12_FRACOES.map(({ row, rotulo }) =>
    f(`ni_${row}`, `ni_${row}`, `round(${GRAOS_TOTAL} / soma_fi_pct * fi_${row})`, [
      { campo: "soma_fi_pct", descricao: "ΣFi (%)" },
      { campo: `fi_${row}`, descricao: `Fi da fração ${rotulo} (%)` },
    ], "Nº de grãos a medir na fração (eq. 1), arredondado ao inteiro mais próximo.", "N_i = \\frac{200}{\\sum F_i} \\times F_i")
  ),
  ...FE12_FRACOES.map(({ row, rotulo }) =>
    f(`n_med_${row}`, `n_med_${row}`, `graos_${row}_n`, [{ campo: `graos_${row}_n`, descricao: `Grãos medidos na fração ${rotulo}` }])
  ),
  // Conferência: medidos = Ni (fração desprezada tem Ni 0 e 0 grãos medidos: confere).
  ...FE12_FRACOES.map(({ row, rotulo }) =>
    f(`contagem_ok_${row}`, `contagem_ok_${row}`, `n_med_${row} == ni_${row} ? 1 : 0`, [
      { campo: `ni_${row}`, descricao: `Ni da fração ${rotulo}` },
      { campo: `n_med_${row}`, descricao: `Medidos na fração ${rotulo}` },
    ], "1 = número de grãos medidos igual ao Ni da fração (fração desprezada: 0 = 0); 0 = faltam ou sobram grãos; vazio = sem % informado.")
  ),
  f("contagem_ok", "contagem_ok", `min(${soma("contagem_ok_")})`, FE12_FRACOES.map(({ row, rotulo }) => ({ campo: `contagem_ok_${row}`, descricao: `Contagem na fração ${rotulo}` })),
    "0 se qualquer fração tem contagem diferente de Ni; 1 se todas conferem; vazio sem frações."),
  f("graos_total", "graos_total_n", `sum(${soma("n_med_")})`, FE12_FRACOES.map(({ row, rotulo }) => ({ campo: `n_med_${row}`, descricao: `Medidos na fração ${rotulo}` }))),
  f("c_medio", "c_medio_mm", `sum(${FE12_FRACOES.map(({ row }) => `graos_${row}_soma_c_mm`).join(", ")}) / graos_total_n`,
    [{ campo: "graos_total_n", descricao: "Grãos medidos" }], "Comprimento médio dos grãos (mm). Com Ni grãos por fração, a média simples é a ponderada da norma.", "c_{médio}"),
  f("e_medio", "e_medio_mm", `sum(${FE12_FRACOES.map(({ row }) => `graos_${row}_soma_e_mm`).join(", ")}) / graos_total_n`,
    [{ campo: "graos_total_n", descricao: "Grãos medidos" }], "Espessura média dos grãos (mm).", "e_{médio}"),
  f("indice_forma", "indice_forma", "round(c_medio_mm / e_medio_mm * 10) / 10", [
    { campo: "c_medio_mm", descricao: "Comprimento médio (mm)" },
    { campo: "e_medio_mm", descricao: "Espessura média (mm)" },
  ], "Índice de forma, ao décimo mais próximo (eq. 2).", "I = \\frac{c_{médio}}{e_{médio}}"),
  f("indice_forma_status", "indice_forma_status", "indice_forma <= lim_forma_max ? 1 : 0", [
    { campo: "indice_forma", descricao: "Índice de forma" },
    { campo: "lim_forma_max", descricao: "Limite máximo (limite_aceite; default 2,0 da DNIT 031/2024-ES)" },
  ], "DNIT 031/2024-ES: I ≤ 2,0 pelo paquímetro (na dosagem, individual). Sem limite configurado não há status."),
];

/** Rótulos legíveis das saídas principais (Excel e laudo PDF). */
const ROTULOS_SAIDAS: Readonly<Record<string, string>> = {
  indice_forma: "Índice de forma (c médio ÷ e médio)",
  indice_forma_status: "Índice de forma — situação",
  c_medio_mm: "Comprimento médio c (mm)",
  e_medio_mm: "Espessura média e (mm)",
  graos_total_n: "Grãos medidos (quantidade)",
  contagem_ok: "Contagem de grãos confere com Ni",
};

const atributos: readonly Campo[] = [
  { name: "obra", label: "Obra", tipo: "text", required: true },
  { name: "data_coleta", label: "Data da coleta", tipo: "date", required: true },
  { name: "contrato", label: "Contrato", tipo: "text", required: false },
  { name: "executor", label: "Executor", tipo: "text", required: true, placeholder: "Nome do laboratorista / operador" },
  { name: "agregado", label: "Identificação do agregado", tipo: "text", required: true, placeholder: "Ex.: Brita 3/4\" — Pedreira Embu" },
  { name: "procedencia", label: "Procedência", tipo: "text", required: false },
];

const pct = (row: string, rotulo: string): Campo => ({
  name: `ret_pct_${row}`,
  label: `% retido na fração ${rotulo}`,
  tipo: "number",
  required: false,
  min: 0,
  max: 100,
  decimals: 1,
  unidade: "%",
});

const graos = (row: string, rotulo: string): Campo => ({
  name: `graos_${row}`,
  label: `Grãos da fração ${rotulo} (c e e, mm)`,
  tipo: "table_log_rows",
  required: false,
  logRowsConfig: {
    maxLinhas: 200,
    colunas: [
      { name: "c_mm", label: "Comprimento c (mm)", tipo: "number", decimals: 1, norma: NORMA, tooltip: "Maior dimensão do grão (Figura A1 da norma)." },
      { name: "e_mm", label: "Espessura e (mm)", tipo: "number", decimals: 1, norma: NORMA, tooltip: "Menor dimensão entre planos paralelos (Figura A1)." },
      { name: "razao_ce", label: "c / e", tipo: "number", decimals: 2, formula_expr: "c_mm / e_mm", norma: NORMA },
    ],
  },
});

export const FE12_INDICE_FORMA: FichaSpec = comFaixas({
  fe_code: "FE12",
  familia: "solos_agregados",
  titulo: "Índice de Forma de Agregado Graúdo — Paquímetro",
  norma_principal: "DNIT 425/2020-ME; limite DNIT 031/2024-ES",
  descricao_brief:
    "Mede comprimento e espessura de ~200 grãos (Ni por fração) e calcula I = c_médio ÷ e_médio. Uma tabela de linhas por " +
    "fração, uma linha por grão.",
  regras_r: [],
  atributos,
  resultado_bruto: [
    ...FE12_FRACOES.map(({ row, rotulo }) => pct(row, rotulo)),
    ...FE12_FRACOES.map(({ row, rotulo }) => graos(row, rotulo)),
    { name: "observacoes", label: "Observações", tipo: "text", required: false },
  ],
  formulas: FORMULAS.map((fx) => (ROTULOS_SAIDAS[fx.output] ? { ...fx, label: ROTULOS_SAIDAS[fx.output] } : fx)),
  outputs_principais: ["indice_forma", "indice_forma_status", "c_medio_mm", "e_medio_mm", "graos_total_n", "contagem_ok"],
  // Para validar: ao menos uma fração com % retido E grãos medidos (a mesma fração). As demais são opcionais.
  gruposCompletos: {
    rotulo: "Ao menos uma fração completa (% retido e medidas dos grãos)",
    mensagem: "Para validar, preencha ao menos uma fração: % retido e as medidas dos grãos.",
    grupos: FE12_FRACOES.map(({ row }) => [`ret_pct_${row}`, `graos_${row}`]),
  },
});
