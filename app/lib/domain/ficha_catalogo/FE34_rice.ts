/**
 * FE34 — Rice Test / Densidade Máxima Teórica (T-40.NN.1).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §3 (R1 + R3) e §12.
 *
 * O ensaio Rice (DNIT 427/2020-ME) determina a densidade máxima teórica (Gmm) de
 * uma mistura asfáltica compactada — ou seja, a densidade que a mistura
 * atingiria se não houvesse nenhum vazio. É o denominador do Grau de
 * Compactação (GC) compulsório para o FE (R4) — sem Gmm não há GC.
 *
 * Faz parte do Wave 1 (7 FEs críticos). Família `misturas_asfalticas`,
 * etapa `laboratorio`.
 *
 * Normas principais:
 *   - DNIT 427/2020-ME — Rice (vácuo); substitui ASTM D2041 (norma
 *     anterior). CoreLok não é prevista na DNIT 427/2020-ME.
 *
 * **11 fórmulas** (DNIT 427/2020-ME §6, §7 Eq. 1–2 e §8 a; T-182 + T-187,
 * SPECS §Qualidade-Formulas-R3 §5, Ruling R3-2). O ensaio roda em no mínimo
 * TRÊS determinações (campo `determinacoes`, table_replicates; aliases
 * `rice_det{k}_{A|B|C|A_sss}`):
 *
 *   #1-3 gmm_det1..3                  = A / (A_eff + B - C), A_eff = A_sss se informada
 *                                       (agregado poroso, §6), senão A  (Eq. 1)
 *   #4  gmm                           = avg(gmm_det1..3)  (§8 a: média; avg ignora null)
 *   #5  gmm_desvio_max                = max(|gmm_detk - gmm|)  (réplicas)
 *   #6  gmm_replicas_status           = 1 se desvio <= 0,020 (§8 a); null com < 3 determinações
 *   #7  densidade_maxima_teorica_kgm3 = Gmm * ρw(T) * 1000  (Eq. 2)
 *   #8  volume_amostra_cm3            = média de (A + B - C) / ρw (indicador interno)
 *   #9  vv_pct                        = (Gmm - Gmb) / Gmm * 100 (Gmb externo: FE22/FE33)
 *   #10 faixa_gmm_valida              = sanity check 2,0 <= Gmm <= 2,8
 *   #11 densidade_referencia_25c      = Gmm * 0,9971  (Eq. 2, água a 25 °C)
 *
 * **Semântica de null (relevante para #4-#6):** `avg` e `max` ignoram null
 * (`_safe_eval.ts`); logo, com 2 determinações o `gmm` é a média das 2 e o
 * `gmm_desvio_max` sai do que existe. Por isso o status exige as TRÊS
 * determinações (`gmm_det1 + gmm_det2 + gmm_det3` é null se qualquer uma
 * faltar): nunca `1` com menos de 3.
 *
 * Implementação: cada fórmula é uma `Formula` conforme `_types.ts`.
 * A UI (assistente e grade de fichas) lê este catálogo e gera campos dinâmicos.
 *
 * **Nota técnica:** as fórmulas deduzidas não substituem revisão por
 * engenheiro de pavimentos. Hipóteses documentadas em cada `nota`.
 */

import type { FichaSpec, Formula } from "./_types";
import { comFaixas } from "./_faixas_campos";

// ----------------------------------------------------------------------------
// Catálogo FE34 — const única exportada
// ----------------------------------------------------------------------------

export const FE34_RICE: FichaSpec = comFaixas({
  fe_code: "FE34",
  familia: "misturas_asfalticas",
  titulo: "Rice Test — Densidade Máxima Teórica",
  norma_principal: "DNIT 427/2020-ME",
  descricao_brief:
    "Ensaio Rice (DNIT 427/2020-ME) para determinar a densidade relativa máxima " +
    "medida (Gmm) da mistura asfáltica solta — base do Vv (FE20) e dos vazios " +
    "de campo (FE22/FE33).",
  regras_r: ["R1", "R3"],
  outputs_principais: [
    "gmm",
    "gmm_replicas_status",
    "densidade_maxima_teorica_kgm3",
    "faixa_gmm_valida",
  ],
  atributos: [
    {
      name: "data_ensaio",
      label: "Data do ensaio",
      tipo: "date",
      required: true,
      tooltip: "Data de execução (YYYY-MM-DD).",
    },
    {
      name: "executor",
      label: "Executor",
      tipo: "text",
      required: true,
      placeholder: "Nome do laboratorista",
    },
    {
      name: "tipo_mistura",
      label: "Tipo de mistura",
      tipo: "select",
      required: true,
      options: [
        { value: "CBUQ", label: "CBUQ (Concreto Asfáltico Usinado a Quente)" },
        { value: "PMQ", label: "PMQ (Pré-Misturado a Quente)" },
        { value: "MICRO", label: "Microrrevestimento" },
        { value: "OUTRO", label: "Outra" },
      ],
    },
    {
      name: "temperatura_ensaio",
      label: "Temperatura de ensaio (°C)",
      tipo: "number",
      required: true,
      default: 25,
      min: 0,
      max: 100,
      decimals: 1,
      tooltip: "(25 ± 1) °C (DNIT 427/2020-ME §3.7 e §5).",
    },
    {
      name: "metodo_teste",
      label: "Método de teste",
      tipo: "select",
      required: true,
      default: "RICE_VACUO",
      options: [
        {
          value: "RICE_VACUO",
          label: "Rice clássico (vácuo)",
          tooltip:
            "DNIT 427/2020-ME §5: vácuo residual (3,7 ± 0,3) kPa por (15 ± 2) min com agitação; banho a (25 ± 1) °C. Equivalente ASTM D2041.",
        },
        {
          value: "RICE_CORE_LOK",
          label: "CoreLok (câmara pressurizada)",
          tooltip:
            "Câmara CoreLok — não prevista na DNIT 427/2020-ME (não usar para aceitação na política do cliente, asfalto 08).",
        },
      ],
    },
  ],
  resultado_bruto: [
    {
      name: "determinacoes",
      label: "Determinações — A, B, C e A_sss (g)",
      tipo: "table_replicates",
      required: true,
      tooltip: "A = seca; B = pic + água; C = pic + amostra + água; A_sss = superfície seca (opcional, §6)",
      tooltip_long:
        "No mínimo três determinações de amostras da mesma mistura (DNIT 427/2020-ME " +
        "§8 a). Por determinação: A = massa da amostra seca ao ar (Tab. 1: 1.500 g para " +
        "TNM 12,5 mm; 2.500 g para 19–25 mm; 5.000 g para ≥ 38 mm), B = massa do " +
        "recipiente completo com água a (25 ± 1) °C, C = massa do recipiente com a " +
        "amostra submersa e completo com água, A_sss = massa da amostra com superfície " +
        "seca após a verificação de absorção (§6) — preencher só se os agregados forem " +
        "porosos. SPECS §Qualidade-Formulas-R3 §5.",
      tableConfig: {
        cols: ["det1", "det2", "det3"],
        rows: ["A", "B", "C", "A_sss"],
        aliasPrefix: "rice",
      },
    },
    {
      name: "temperatura_agua",
      label: "Temperatura da água (°C)",
      tipo: "number",
      required: true,
      default: 25,
      min: 0,
      max: 100,
      decimals: 1,
      tooltip: "Temperatura da água usada no ensaio.",
    },
    {
      name: "densidade_agua_T",
      label: "Densidade da água a T (g/cm³)",
      tipo: "number",
      required: true,
      default: 0.9971,
      min: 0.9,
      max: 1.001,
      decimals: 4,
      tooltip:
        "Massa específica da água na temperatura do ensaio. DNIT 427/2020-ME Nota " +
        "3: 0,9971 g/cm³ a 25 °C (ensaio em banho a (25 ± 1) °C, §3.7). Para outra " +
        "temperatura, usar a massa específica da água correspondente.",
    },
    {
      name: "gmb_referencia",
      label: "Gmb referência (densidade bulk externa)",
      tipo: "number",
      required: false,
      min: 1.5,
      max: 3.0,
      decimals: 3,
      tooltip:
        "Densidade bulk (Gmb) de um corpo de prova compactado — " +
        "input do FE22 (sonda) ou FE33 (densímetro). " +
        "Necessário apenas para calcular Vv (vazios).",
    },
  ],
  // Ordem de avaliação = ordem do array (`calcular`): as 3 Gmm por determinação,
  // depois a média, o desvio e o status; só então os derivados que leem `gmm`.
  formulas: [
    // #1-3 — Gmm por determinação (DNIT 427/2020-ME §7 Eq. 1; §6 agregado poroso)
    gmmPorDeterminacao(1),
    gmmPorDeterminacao(2),
    gmmPorDeterminacao(3),
    // #4 — Gmm = média das determinações (§8 a)
    {
      id: "FE34_gmm",
      output: "gmm",
      formula_tex: "G_{mm} = \\overline{G_{mm,k}}",
      formula_expr: "avg(gmm_det1, gmm_det2, gmm_det3)",
      vars: [
        { campo: "gmm_det1", descricao: "Gmm da determinação 1" },
        { campo: "gmm_det2", descricao: "Gmm da determinação 2" },
        { campo: "gmm_det3", descricao: "Gmm da determinação 3" },
      ],
      norma: "DNIT 427/2020-ME §8 a",
      nota:
        "Resultado = média de no mínimo três determinações da mesma mistura (§8 a). " +
        "`avg` ignora determinação vazia: com 2 preenchidas a média sai das 2, mas o " +
        "`gmm_replicas_status` só fecha com as 3. Adimensional (não multiplicar por ρw: " +
        "isso é a MEmm, Eq. 2). Substitui ASTM D2041 (norma anterior). " +
        "Corrigido em 2026-10 (T-187) — antes: A / (A + B − C) numa determinação única " +
        "(T-182: sem fator de calibração, sem D e sem ρw).",
    },
    // #5 — maior desvio das determinações em relação à média (§8 a)
    {
      id: "FE34_gmm_desvio_max",
      output: "gmm_desvio_max",
      formula_tex: "\\Delta_{max} = \\max_k |G_{mm,k} - G_{mm}|",
      formula_expr:
        "max(abs(gmm_det1 - gmm), abs(gmm_det2 - gmm), abs(gmm_det3 - gmm))",
      vars: [
        { campo: "gmm_det1", descricao: "Gmm da determinação 1" },
        { campo: "gmm_det2", descricao: "Gmm da determinação 2" },
        { campo: "gmm_det3", descricao: "Gmm da determinação 3" },
        { campo: "gmm", descricao: "Gmm médio (#4)" },
      ],
      norma: "DNIT 427/2020-ME §8 a",
      nota:
        "Maior |Gmm_k − Gmm médio|. `max` ignora determinação vazia (null), então o " +
        "desvio de uma ficha incompleta sai do que existe — o veredito está no status (#6). " +
        "Novo em 2026-10 (T-187).",
    },
    // #6 — réplicas dentro de ± lim_gmm_replicas_max (default 0,020) (1 = ok, 0 = diverge; null com < 3 determinações)
    {
      id: "FE34_gmm_replicas_status",
      output: "gmm_replicas_status",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & \\Delta_{max} \\leq \\Delta_{lim} \\\\ 0 & \\text{caso contrário} \\end{cases}",
      formula_expr:
        "(gmm_det1 + gmm_det2 + gmm_det3) > 0 ? (gmm_desvio_max <= lim_gmm_replicas_max ? 1 : 0) : 0 / 0", // sem literal null no _safe_eval: 0/0 → null
      vars: [
        { campo: "gmm_det1", descricao: "Gmm da determinação 1" },
        { campo: "gmm_det2", descricao: "Gmm da determinação 2" },
        { campo: "gmm_det3", descricao: "Gmm da determinação 3" },
        { campo: "gmm_desvio_max", descricao: "Maior desvio em relação à média (#5)" },
        { campo: "lim_gmm_replicas_max", descricao: "Desvio máximo da obra (limite_aceite; default 0,020 g/cm³)" },
      ],
      norma: "DNIT 427/2020-ME §8 a",
      nota:
        "As determinações não devem divergir mais de ± 0,020 g/cm³ da média (§8 a). " +
        "Sem as três determinações a soma dá null (aritmética com null → null), o " +
        "ternário devolve null e o status NÃO finge aprovação. 1 = ok, 0 = diverge. " +
        "Novo em 2026-10 (T-187). Desvio máximo configurável por obra " +
        "(lim_gmm_replicas_max, default 0,020; T-227 S3a.3). Sem o limite, null.",
    },
    // #7 — Densidade máxima teórica em kg/m³
    //
    // DNIT 427/2020-ME §7 Eq. 2: MEmm = Gmm × ρw(T); × 1000 para kg/m³.
    // Gmm é adimensional, então ρw entra aqui.
    {
      id: "FE34_densidade_max_teorica_kgm3",
      output: "densidade_maxima_teorica_kgm3",
      formula_tex: "ME_{mm} = G_{mm} \\cdot \\rho_w(T) \\cdot 1000",
      formula_expr: "gmm * densidade_agua_T * 1000",
      vars: [
        { campo: "gmm", descricao: "Gmm médio adimensional (#4)" },
        { campo: "densidade_agua_T", descricao: "Densidade água a T (g/cm³)" },
      ],
      norma: "DNIT 427/2020-ME §7 Eq. 2",
      nota:
        "Substitui ASTM D2041 (norma anterior). " +
        "Massa específica máxima medida em kg/m³. ρw = 0,9971 g/cm³ a 25 °C (Nota 3). " +
        "Corrigido em 2026-10 (T-182) — antes: gmm * 1000 (com o ρw embutido no #1).",
    },
    // #8 — Volume da amostra (cm³): média das determinações
    {
      id: "FE34_volume_amostra",
      output: "volume_amostra_cm3",
      formula_tex: "V_{amostra} = \\overline{\\left(\\frac{A + B - C}{\\rho_w}\\right)}",
      formula_expr:
        "avg(rice_det1_A + rice_det1_B - rice_det1_C, " +
        "rice_det2_A + rice_det2_B - rice_det2_C, " +
        "rice_det3_A + rice_det3_B - rice_det3_C) / densidade_agua_T",
      vars: [
        { campo: "rice_det1_A", descricao: "A da determinação 1 (g)" },
        { campo: "rice_det1_B", descricao: "B da determinação 1 (g)" },
        { campo: "rice_det1_C", descricao: "C da determinação 1 (g)" },
        { campo: "rice_det2_A", descricao: "A da determinação 2 (g)" },
        { campo: "rice_det2_B", descricao: "B da determinação 2 (g)" },
        { campo: "rice_det2_C", descricao: "C da determinação 2 (g)" },
        { campo: "rice_det3_A", descricao: "A da determinação 3 (g)" },
        { campo: "rice_det3_B", descricao: "B da determinação 3 (g)" },
        { campo: "rice_det3_C", descricao: "C da determinação 3 (g)" },
        { campo: "densidade_agua_T", descricao: "Densidade água a T" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Volume da amostra para auditoria (massa de água deslocada ÷ ρw), média das " +
        "determinações preenchidas (`avg` ignora a vazia). Não é resultado da DNIT 427/2020-ME. " +
        "Corrigido em 2026-10 (T-187) — antes: (A + B − C) / ρw de uma determinação única.",
    },
    // #9 — Vazios da mistura (%) — requer Gmb externo
    //
    // Vv = (Gmm - Gmb) / Gmm * 100
    // Gmb = densidade bulk de corpo de prova compactado (FE22 sonda / FE33 densímetro)
    {
      id: "FE34_vv_pct",
      output: "vv_pct",
      formula_tex: "V_v = \\frac{G_{mm} - G_{mb}}{G_{mm}} \\times 100",
      formula_expr: "(gmm - gmb_referencia) / gmm * 100",
      vars: [
        { campo: "gmm", descricao: "Gmm médio (#4)" },
        { campo: "gmb_referencia", descricao: "Gmb referência (FE22/FE33)" },
      ],
      norma: "DNIT 449/2024-PRO §4.7 Eq. 7",
      nota:
        "Substitui AASHTO T269 / R3 (norma anterior). Vv = 100·(1 − " +
        "Gmb/Gmm). Gmb pela DNIT 428/2022-ME (CP moldado ou testemunho). " +
        "Equivalente AASHTO T269.",
    },
    // #10 — Sanity check: Gmm na faixa esperada (2.0-2.8 para CBUQ)
    //
    // Ternário retorna 1 (ok), 0 (alerta), ou null se Gmm indefinido.
    {
      id: "FE34_faixa_gmm_valida",
      output: "faixa_gmm_valida",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & 2.0 \\leq G_{mm} \\leq 2.8 \\\\ 0 & \\text{caso contrário} \\end{cases}",
      formula_expr:
        "gmm >= 2.0 && gmm <= 2.8 ? 1 : 0",
      vars: [{ campo: "gmm", descricao: "Gmm médio (#4)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "CBUQ típico Gmm 2.4-2.7. Fora de 2.0-2.8 indica erro de ensaio " +
        "(provável erro de massa ou calibração). Resultado 0 = revisar.",
    },
    // #11 — Massa específica máxima referida a 25 °C
    //
    // DNIT 427/2020-ME Eq. 2 com ρw(25 °C) = 0,9971 g/cm³ (Nota 3).
    {
      id: "FE34_densidade_ref_25c",
      output: "densidade_referencia_25c",
      formula_tex: "ME_{mm,25°C} = 0{,}9971 \\cdot G_{mm}",
      formula_expr: "gmm * 0.9971",
      vars: [{ campo: "gmm", descricao: "Gmm médio adimensional (#4)" }],
      norma: "DNIT 427/2020-ME §7 Eq. 2",
      nota:
        "Substitui ASTM D2041 §11.3 (norma anterior). " +
        "Massa específica máxima medida referida a 25 °C. Com Gmm adimensional, " +
        "a correção de temperatura da versão anterior deixa de existir. " +
        "Corrigido em 2026-10 (T-182) — antes: gmm * 0.9971 / densidade_agua_T.",
    },
  ],
});

// ----------------------------------------------------------------------------
// Fábrica das 3 fórmulas gmm_det{k} (idênticas salvo o índice da determinação)
// ----------------------------------------------------------------------------

/**
 * Gmm de UMA determinação: A / (A_eff + B − C), com `A_eff = A_sss` se a massa
 * com superfície seca foi informada (agregado poroso, §6) e `A` caso contrário.
 *
 * `sum(A_sss) > 0` é o fallback de campo opcional: `sum` de nulo vale 0, então a
 * condição nunca é null (um `A_sss > 0` direto daria null e anularia o Gmm).
 * Ruling R3-2: a massa SSS substitui A só no denominador (forma da ASTM D2041
 * §12.3, da qual a DNIT 427/2020-ME é tradução); o numerador segue sendo a massa
 * seca. Ler "substituir a massa A" (§6) também no numerador daria 1235/(1235+…),
 * que não é o Gmm da amostra seca.
 */
function gmmPorDeterminacao(k: 1 | 2 | 3): Formula {
  const A = `rice_det${k}_A`;
  const B = `rice_det${k}_B`;
  const C = `rice_det${k}_C`;
  const S = `rice_det${k}_A_sss`;
  return {
    id: `FE34_gmm_det${k}`,
    output: `gmm_det${k}`,
    formula_tex:
      "G_{mm,k} = \\frac{A}{A_{ef} + B - C},\\; A_{ef} = A_{sss}\\ \\text{ou}\\ A",
    formula_expr: `${A} / ((sum(${S}) > 0 ? ${S} : ${A}) + ${B} - ${C})`,
    vars: [
      { campo: A, descricao: `Massa da amostra seca — determinação ${k} (g)` },
      { campo: B, descricao: `Massa do recipiente com água — determinação ${k} (g)` },
      { campo: C, descricao: `Massa recipiente + amostra + água — determinação ${k} (g)` },
      { campo: S, descricao: `Massa com superfície seca (opcional, §6) — determinação ${k} (g)` },
    ],
    norma: "DNIT 427/2020-ME §7 Eq. 1; §6 (agregado poroso)",
    nota:
      `Gmm da determinação ${k}. Sem A_sss: Eq. 1 pura, A / (A + B − C). Com A_sss ` +
      "(agregado poroso, §6): A / (A_sss + B − C) — a massa SSS substitui A só no " +
      "denominador (Ruling R3-2, forma da ASTM D2041 §12.3); conferir a íntegra da " +
      "ASTM antes da liberação. O fator de calibração do picnômetro e a massa submersa " +
      "CoreLok não fazem parte da DNIT 427/2020-ME; a calibração é a própria " +
      "determinação de B a 25 °C com placa de vidro (§5 a). Novo em 2026-10 (T-187); " +
      "T-182 — antes: A / (A + (B − C) · fator_calibracao_pic − D) · ρw.",
  };
}
