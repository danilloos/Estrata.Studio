/**
 * FE14 — Caracterização de Ligante Betuminoso: Asfalto-Borracha (T-40.NN.4, Wave 2).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §2 (inventário Wave 2)
 * Especificação: DNIT 111/2009-EM.
 *
 * Ligante modificado por borracha moída de pneu (processo úmido ou seco).
 * Mesma família estrutural de FE15/FE16/FE17/FE28/FE29 (caracterização
 * reológica de ligante betuminoso) — mesmo conjunto de 6 ensaios "originais"
 * + 4 ensaios pós-envelhecimento RTFOT, mudando apenas número de leituras
 * de viscosidade e os limites de aceitação por tipo de ligante.
 *
 * Normas: DNIT 111/2009-EM (especificação); métodos DNIT 155/2010-ME,
 * DNIT 131/2010-ME, ABNT NBR 15529:2026, 15086:2022, 11341:2014,
 * 15235:2009, DNIT 384/2022-ME.
 *
 * **10 fórmulas originais** (+1 `pa_rtfot_status`, +3 status por
 * `tipo_ab` e +1 IST `pen_index` em T-187 = 15 no total):
 *
 *   #1  viscosidade_175_media       = AVERAGE(H,I,J)                    NBR 15529:2026
 *   #2  penetracao_media            = AVERAGE(H,I,J)                    DNIT 155/2010-ME
 *   #3  ponto_amolecimento_media    = AVERAGE(anel1,anel2)              DNIT 131/2010-ME
 *   #4  recuperacao_elastica_pct    = (L0-((r1+r2+r3)/3))/L0*100        NBR 15086:2022
 *   #5  ponto_fulgor_corrigido      = leitura + 0.25*(101.3-pressao)    NBR 11341:2014
 *   #6  separacao_fase_delta        = -(anel1_topo - anel2_fundo)       DNIT 384/2022-ME
 *   #7  penetracao_rtfot_pct        = AVERAGE(H,I,J)/penetracao_media*100  DNIT 111/2009-EM
 *   #8  variacao_pa_rtfot           = AVERAGE(anel1,anel2) - pa_media   DNIT 111/2009-EM
 *   #8b pa_rtfot_status             = |variacao_pa_rtfot| <= 10        DNIT 111/2009-EM
 *   #9  recuperacao_elastica_rtfot_pct = rec_el_rtfot/rec_el_media*100  DNIT 111/2009-EM
 *   #10 variacao_massa_pct          = média das 2 variações percentuais NBR 15235:2009
 *
 * **Null propagation:** `_safe_eval` propaga `null` automaticamente quando
 * uma variável está ausente — os guardas `IF(H="","",...)` /
 * `IF(H>0,...,"N/A")` (blank-guards) não
 * precisam ser portados; o resultado já é `null` sem input.
 *
 * **Limite de variação do PA pós-RTFOT — RESOLVIDO (2026-08-29).** A
 * limite estava em branco e a versão anterior
 * usava provisoriamente a faixa da FE15 (-5 a +7 °C, por analogia de
 * família). A fonte normativa correta é a **DNIT 111/2009-EM, Tabela 1**
 * (cimento asfáltico modificado por borracha de pneus, via úmida
 * "Terminal Blending"), bloco "Efeito do calor e do ar (RTFOT) a 163 °C":
 *
 *   - Variação em massa, máx ............................. 1 %   (NBR 15235)
 *   - **Variação do Ponto de Amolecimento, máx ......... 10 °C** (DNER-ME 247/94)
 *   - Porcentagem de Penetração Original, mín ........... 55 %  (DNER-ME 003/99)
 *   - Porcentagem da Recuperação Elástica Original, mín . 100 % (NBR 15086)
 *
 * Os limites são idênticos para AB-8 e AB-22. A fonte usada aqui é o PDF
 * oficial da norma DNIT 111-EM.
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

/** Status parciais que compõem `fe14_status` (T-227 S3d.2). */
const FE14_STATUS = [
  "visc_175_status",
  "pa_status",
  "rec_el_status",
  "pa_rtfot_status",
  "pen_status",
  "fulgor_status",
  "sep_fase_status",
  "pen_retida_status",
  "rec_el_rtfot_status",
  "massa_status",
] as const;

// ----------------------------------------------------------------------------
// Catálogo FE14 — const única exportada
// ----------------------------------------------------------------------------

export const FE14_ASFALTO_BORRACHA: FichaSpec = comFaixas({
  fe_code: "FE14",
  familia: "ligantes",
  titulo: "Caracterização de Ligante Betuminoso — Asfalto-Borracha",
  norma_principal: "DNIT 111/2009-EM",
  descricao_brief:
    "Caracterização reológica do ligante Asfalto-Borracha: viscosidade, " +
    "penetração, ponto de amolecimento, recuperação elástica, ponto de " +
    "fulgor, separação de fase e efeitos do envelhecimento RTFOT.",
  regras_r: ["R20", "R21", "R22", "R23", "R24", "R25", "R26", "R27"],
  atributos: [
    {
      name: "tipo_ab",
      label: "Tipo de asfalto-borracha",
      tipo: "select",
      required: true,
      options: [
        { value: "AB_8", label: "AB-8" },
        { value: "AB_22", label: "AB-22" },
      ],
      tooltip: "DNIT 111/2009-EM Tab. 1: limites distintos por tipo.",
      tooltip_long:
        "DNIT 111/2009-EM Tab. 1: viscosidade Brookfield a 175 °C (AB-8 " +
        "800–2000 cP; AB-22 2200–4000 cP), ponto de amolecimento mín (55 / " +
        "57 °C) e recuperação elástica mín (50 / 55 %) mudam com o tipo. Sem " +
        "o tipo, os status de viscosidade, PA e RE ficam vazios.",
    },
    {
      name: "amostra_identificacao",
      label: "Identificação da amostra",
      tipo: "text",
      required: true,
      tooltip: "Ex.: Lote 2026/001, nota fiscal do fornecedor.",
      placeholder: "Lote 2026/001",
    },
    {
      name: "fornecedor",
      label: "Fornecedor",
      tipo: "text",
      required: true,
      placeholder: "Refinaria / distribuidor",
    },
    {
      name: "data_ensaio",
      label: "Data do ensaio",
      tipo: "date",
      required: true,
    },
    {
      name: "executor",
      label: "Executor",
      tipo: "text",
      required: true,
      placeholder: "Nome do laboratorista",
    },
  ],
  resultado_bruto: [
    // === Viscosidade Brookfield 175°C, Spindle 3 / 20 RPM (3 leituras, cP) ===
    {
      name: "visc_175_r1",
      label: "Viscosidade 175°C leitura 1 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip:
        "ABNT NBR 15529:2026. Spindle 3, 20 rpm (RV), 175 ± 1 °C, 3 leituras. Limite DNIT 111/2009-EM: 800–2000 cP (AB-8), 2200–4000 cP (AB-22).",
    },
    {
      name: "visc_175_r2",
      label: "Viscosidade 175°C leitura 2 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
    },
    {
      name: "visc_175_r3",
      label: "Viscosidade 175°C leitura 3 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
    },
    // === Penetração 25°C, 100g/5s (3 réplicas, dmm) ===
    {
      name: "pen_r1",
      label: "Penetração réplica 1 (dmm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 500,
      decimals: 1,
      tooltip: "DNIT 155/2010-ME. 25 °C, 100 g, 5 s. Limite 30–70 (DNIT 111/2009-EM).",
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Réplica fora da faixa esperada (30-70 dmm). Confirme o valor.",
          regra: (ctx) => {
            const v = Number(ctx.value);
            return v >= 15 && v <= 90;
          },
        },
      ],
    },
    {
      name: "pen_r2",
      label: "Penetração réplica 2 (dmm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 500,
      decimals: 1,
    },
    {
      name: "pen_r3",
      label: "Penetração réplica 3 (dmm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 500,
      decimals: 1,
    },
    // === Ponto de Amolecimento (2 anéis, °C) ===
    {
      name: "pa_anel1",
      label: "Ponto amolecimento anel 1 (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip: "DNIT 131/2010-ME. Banho 5 ± 1 °C / 15 min. Mín 55 °C (AB-8) / 57 °C (AB-22).",
    },
    {
      name: "pa_anel2",
      label: "Ponto amolecimento anel 2 (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
    },
    // === Recuperação Elástica (ductilômetro 25°C / 5cm/min, cm) ===
    {
      name: "rec_el_comprimento_inicial",
      label: "Comprimento amostra pós-tração (cm)",
      tipo: "number",
      required: true,
      default: 10,
      min: 0,
      max: 50,
      decimals: 1,
      tooltip: "ABNT NBR 15086:2022. Alongamento 10 cm (DNIT 111/2009-EM Tab. 1).",
    },
    {
      name: "rec_el_r1",
      label: "Comprimento pós-justaposição 1 (cm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 1,
    },
    {
      name: "rec_el_r2",
      label: "Comprimento pós-justaposição 2 (cm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 1,
    },
    {
      name: "rec_el_r3",
      label: "Comprimento pós-justaposição 3 (cm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 1,
    },
    // === Ponto de Fulgor (vaso aberto Cleveland) ===
    {
      name: "fulgor_leitura_termometro",
      label: "Leitura termômetro (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 400,
      decimals: 1,
      tooltip: "ABNT NBR 11341:2014. Taxa inicial 5-17°C/min; a 56°C do esperado, 5-6°C/min.",
    },
    {
      name: "fulgor_pressao_barometrica",
      label: "Pressão barométrica ambiente (kPa)",
      tipo: "number",
      required: true,
      default: 101.3,
      min: 80,
      max: 110,
      decimals: 2,
    },
    // === Separação de Fase (estabilidade à estocagem, tubo vertical) ===
    {
      name: "sep_fase_anel1_topo",
      label: "PA anel 1 — topo do tubo (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip: "DNIT 384/2022-ME. Estabilidade à estocagem, máx 9 °C (DNIT 111/2009-EM).",
    },
    {
      name: "sep_fase_anel2_fundo",
      label: "PA anel 2 — fundo do tubo (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
    },
    // === RTFOT — Penetração pós-envelhecimento (3 leituras, dmm) ===
    {
      name: "pen_rtfot_r1",
      label: "RTFOT — Penetração pós-ensaio 1 (dmm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 500,
      decimals: 1,
      tooltip: "ABNT NBR 15235:2009 (equivalente ASTM D2872). Mín 55 % da penetração original.",
    },
    {
      name: "pen_rtfot_r2",
      label: "RTFOT — Penetração pós-ensaio 2 (dmm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 500,
      decimals: 1,
    },
    {
      name: "pen_rtfot_r3",
      label: "RTFOT — Penetração pós-ensaio 3 (dmm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 500,
      decimals: 1,
    },
    // === RTFOT — Ponto de Amolecimento pós-envelhecimento (2 anéis, °C) ===
    {
      name: "pa_rtfot_anel1",
      label: "RTFOT — PA anel 1 (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
    },
    {
      name: "pa_rtfot_anel2",
      label: "RTFOT — PA anel 2 (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
    },
    // === RTFOT — Recuperação Elástica pós-envelhecimento (3 leituras, cm) ===
    {
      name: "rec_el_rtfot_r1",
      label: "RTFOT — Comprimento pós-justaposição 1 (cm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 1,
      tooltip: "ABNT NBR 15086:2022 no resíduo RTFOT. Mín 100 % da RE original.",
    },
    {
      name: "rec_el_rtfot_r2",
      label: "RTFOT — Comprimento pós-justaposição 2 (cm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 1,
    },
    {
      name: "rec_el_rtfot_r3",
      label: "RTFOT — Comprimento pós-justaposição 3 (cm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 1,
    },
    // === RTFOT — Variação de Massa (2 recipientes, g) ===
    {
      name: "massa_recip1_antes",
      label: "RTFOT — Recipiente 1, massa antes (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 3,
      tooltip: "ABNT NBR 15235:2009. 163 °C, 85 min. Máx 1 % (DNIT 111/2009-EM).",
    },
    {
      name: "massa_recip1_depois",
      label: "RTFOT — Recipiente 1, massa depois (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 3,
    },
    {
      name: "massa_recip2_antes",
      label: "RTFOT — Recipiente 2, massa antes (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 3,
    },
    {
      name: "massa_recip2_depois",
      label: "RTFOT — Recipiente 2, massa depois (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 3,
    },
  ],
  formulas: [
    // #1 — Viscosidade Brookfield 175°C, média (3 leituras)
    {
      id: "FE14_visc_175_media",
      output: "viscosidade_175_media",
      formula_tex: "\\frac{v_1+v_2+v_3}{3}",
      formula_expr: "(visc_175_r1 + visc_175_r2 + visc_175_r3) / 3",
      vars: [
        { campo: "visc_175_r1", descricao: "Leitura 1 (cP)" },
        { campo: "visc_175_r2", descricao: "Leitura 2 (cP)" },
        { campo: "visc_175_r3", descricao: "Leitura 3 (cP)" },
      ],
      norma: "ABNT NBR 15529:2026",
      nota:
        "Média das 3 leituras (1, 2 e 3 min) a 175 ± 1 °C, spindle 3, 20 rpm " +
        "(modelo RV). Limite DNIT 111/2009-EM Tab. 1: 800–2000 cP (AB-8) e " +
        "2200–4000 cP (AB-22). A faixa 1400–1700 cP é referência interna, sem " +
        "respaldo normativo na norma citada.",
    },
    {
      id: "FE14_visc_175_status",
      output: "visc_175_status",
      label: "Viscosidade a 175 °C — situação",
      formula_tex: "\\text{AB-8: } 800 \\leq \\eta \\leq 2000;\\ \\text{AB-22: } 2200 \\leq \\eta \\leq 4000",
      formula_expr:
        "tipo_ab == \"AB_22\" ? (viscosidade_175_media >= lim_ab_visc_175_min_cp_ab22 && viscosidade_175_media <= lim_ab_visc_175_max_cp_ab22 ? 1 : 0) : (tipo_ab == \"AB_8\" ? (viscosidade_175_media >= lim_ab_visc_175_min_cp_ab8 && viscosidade_175_media <= lim_ab_visc_175_max_cp_ab8 ? 1 : 0) : tipo_ab_sem_limite)",
      vars: [
        { campo: "tipo_ab", descricao: "Tipo de asfalto-borracha" },
        { campo: "viscosidade_175_media", descricao: "Viscosidade 175 °C média (#1)" },
        { campo: "lim_ab_visc_175_min_cp_ab8", descricao: "Mínimo AB-8 (limite_aceite; default 800 cP)" },
        { campo: "lim_ab_visc_175_max_cp_ab8", descricao: "Máximo AB-8 (limite_aceite; default 2000 cP)" },
        { campo: "lim_ab_visc_175_min_cp_ab22", descricao: "Mínimo AB-22 (limite_aceite; default 2200 cP)" },
        { campo: "lim_ab_visc_175_max_cp_ab22", descricao: "Máximo AB-22 (limite_aceite; default 4000 cP)" },
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota:
        "DNIT 111/2009-EM Tab. 1: viscosidade Brookfield a 175 °C, spindle 3, " +
        "20 rpm — AB-8 800–2000 cP, AB-22 2200–4000 cP. 1 = conforme. " +
        "Sem tipo_ab → null via `tipo_ab_sem_limite` (variável inexistente, documentada): o status não finge aprovação. Adicionado em 2026-10 (T-187).",
    },
    // #2 — Penetração média (3 réplicas)
    {
      id: "FE14_pen_media",
      output: "penetracao_media",
      label: "Penetração média (dmm)",
      formula_tex: "\\frac{p_1+p_2+p_3}{3}",
      formula_expr: "(pen_r1 + pen_r2 + pen_r3) / 3",
      vars: [
        { campo: "pen_r1", descricao: "Réplica 1 (dmm)" },
        { campo: "pen_r2", descricao: "Réplica 2 (dmm)" },
        { campo: "pen_r3", descricao: "Réplica 3 (dmm)" },
      ],
      norma: "DNIT 155/2010-ME",
      nota:
        "25 °C, 100 g, 5 s; média de ≥ 3 determinações, arredondada à " +
        "unidade; amplitude máx−mín ≤ 2 (0–49) ou ≤ 4 (50–149) décimos de " +
        "mm (Tab. 3). Limite DNIT 111/2009-EM Tab. 1: 30–70 (AB-8 e AB-22). " +
        "Equivalente ABNT NBR 6576:2007; a DNIT 111 cita DNER-ME 003/99, " +
        "substituída pela DNIT 155/2010-ME.",
    },
    // #3 — Ponto de Amolecimento médio (2 anéis)
    {
      id: "FE14_pa_media",
      output: "ponto_amolecimento_media",
      label: "Ponto de amolecimento médio (°C)",
      formula_tex: "\\frac{a_1+a_2}{2}",
      formula_expr: "(pa_anel1 + pa_anel2) / 2",
      vars: [
        { campo: "pa_anel1", descricao: "Anel 1 (°C)" },
        { campo: "pa_anel2", descricao: "Anel 2 (°C)" },
      ],
      norma: "DNIT 131/2010-ME",
      nota:
        "Média das 2 esferas; repetir se diferirem > 1 °C. Limite DNIT " +
        "111/2009-EM Tab. 1: mín 55 °C (AB-8), mín 57 °C (AB-22). " +
        "Equivalente ABNT NBR 6560:2016 (arredonda a 0,5 °C). A DNIT " +
        "111/2009-EM cita DNER-ME 247/94, que no catálogo DNIT é o anel e " +
        "bola de material termoplástico de demarcação viária.",
    },
    {
      id: "FE14_pa_status",
      output: "pa_status",
      label: "Ponto de amolecimento — situação",
      formula_tex: "PA \\geq 55\\ (\\text{AB-8}) \\text{ ou } 57\\ (\\text{AB-22})",
      formula_expr:
        "tipo_ab == \"AB_22\" ? (ponto_amolecimento_media >= lim_ab_pa_min_c_ab22 ? 1 : 0) : (tipo_ab == \"AB_8\" ? (ponto_amolecimento_media >= lim_ab_pa_min_c_ab8 ? 1 : 0) : tipo_ab_sem_limite)",
      vars: [
        { campo: "tipo_ab", descricao: "Tipo de asfalto-borracha" },
        { campo: "ponto_amolecimento_media", descricao: "PA médio (#3)" },
        { campo: "lim_ab_pa_min_c_ab8", descricao: "Mínimo AB-8 (limite_aceite; default 55 °C)" },
        { campo: "lim_ab_pa_min_c_ab22", descricao: "Mínimo AB-22 (limite_aceite; default 57 °C)" },
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota:
        "DNIT 111/2009-EM Tab. 1: ponto de amolecimento mín 55 °C (AB-8) e 57 °C (AB-22). 1 = conforme. " +
        "Sem tipo_ab → null via `tipo_ab_sem_limite` (variável inexistente, documentada): o status não finge aprovação. Adicionado em 2026-10 (T-187).",
    },
    // IST (Pfeiffer & Van Doormaal) — política do cliente, asfalto 01
    {
      id: "FE14_pen_index",
      output: "pen_index",
      label: "Índice de susceptibilidade térmica (IST)",
      formula_tex:
        "IST = \\frac{500\\log PEN + 20\\,PA - 1951}{120 - 50\\log PEN + PA}",
      formula_expr:
        "(500 * log10(penetracao_media) + 20 * ponto_amolecimento_media - 1951) / (120 - 50 * log10(penetracao_media) + ponto_amolecimento_media)",
      vars: [
        { campo: "penetracao_media", descricao: "Penetração média" },
        { campo: "ponto_amolecimento_media", descricao: "PA médio" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 Obs. (1)",
      nota:
        "Índice de susceptibilidade térmica de Pfeiffer & Van Doormaal " +
        "(penetração 800 no PA); PEN em 0,1 mm e PA em °C, log = log10. " +
        "política do cliente, asfalto 01 pede IST para ligante convencional ou modificado. " +
        "Mesma expressão da FE17 (DNIT 095/2006-EM, faixa −1,5 a +0,7 do CAP " +
        "convencional); a DNIT 111/2009-EM não fixa faixa de IST para o asfalto-borracha. Penetração nula ou ausente → null. " +
        "Adicionado em 2026-10 (T-187).",
    },
    // #4 — Recuperação Elástica (%)
    {
      id: "FE14_recuperacao_elastica",
      output: "recuperacao_elastica_pct",
      label: "Recuperação elástica (%)",
      formula_tex:
        "\\frac{L_0 - \\frac{r_1+r_2+r_3}{3}}{L_0} \\times 100",
      formula_expr:
        "(rec_el_comprimento_inicial - ((rec_el_r1 + rec_el_r2 + rec_el_r3) / 3)) / rec_el_comprimento_inicial * 100",
      vars: [
        { campo: "rec_el_comprimento_inicial", descricao: "Comprimento pós-tração (cm)" },
        { campo: "rec_el_r1", descricao: "Pós-justaposição 1 (cm)" },
        { campo: "rec_el_r2", descricao: "Pós-justaposição 2 (cm)" },
        { campo: "rec_el_r3", descricao: "Pós-justaposição 3 (cm)" },
      ],
      norma: "ABNT NBR 15086:2022",
      nota:
        "25 °C, tração a 10 cm, média de 3 CPs. Limite DNIT 111/2009-EM " +
        "Tab. 1: mín 50 % (AB-8), mín 55 % (AB-22).",
    },
    {
      id: "FE14_rec_el_status",
      output: "rec_el_status",
      label: "Recuperação elástica — situação",
      formula_tex: "RE \\geq 50\\ (\\text{AB-8}) \\text{ ou } 55\\ (\\text{AB-22})",
      formula_expr:
        "tipo_ab == \"AB_22\" ? (recuperacao_elastica_pct >= lim_ab_rec_elastica_min_pct_ab22 ? 1 : 0) : (tipo_ab == \"AB_8\" ? (recuperacao_elastica_pct >= lim_ab_rec_elastica_min_pct_ab8 ? 1 : 0) : tipo_ab_sem_limite)",
      vars: [
        { campo: "tipo_ab", descricao: "Tipo de asfalto-borracha" },
        { campo: "recuperacao_elastica_pct", descricao: "Recuperação elástica (#4)" },
        { campo: "lim_ab_rec_elastica_min_pct_ab8", descricao: "Mínimo AB-8 (limite_aceite; default 50 %)" },
        { campo: "lim_ab_rec_elastica_min_pct_ab22", descricao: "Mínimo AB-22 (limite_aceite; default 55 %)" },
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota:
        "DNIT 111/2009-EM Tab. 1: recuperação elástica a 25 °C mín 50 % (AB-8) e 55 % (AB-22). 1 = conforme. " +
        "Sem tipo_ab → null via `tipo_ab_sem_limite` (variável inexistente, documentada): o status não finge aprovação. Adicionado em 2026-10 (T-187).",
    },
    // #5 — Ponto de Fulgor corrigido (pressão barométrica)
    {
      id: "FE14_ponto_fulgor",
      output: "ponto_fulgor_corrigido",
      formula_tex: "T_{leitura} + 0.25 \\times (101.3 - P_{atm})",
      formula_expr:
        "fulgor_leitura_termometro + 0.25 * (101.3 - fulgor_pressao_barometrica)",
      vars: [
        { campo: "fulgor_leitura_termometro", descricao: "Leitura termômetro (°C)" },
        { campo: "fulgor_pressao_barometrica", descricao: "Pressão barométrica (kPa)" },
      ],
      norma: "ABNT NBR 11341:2014",
      nota:
        "Correção padrão para desvio da pressão atmosférica padrão (101.3 kPa)." +
        " Limite mín 235 °C (DNIT 111/2009-EM Tab. 1). Correção barométrica " +
        "0,25 × (101,3 − P) a conferir na íntegra da ABNT NBR 11341:2014.",
    },
    // #6 — Separação de Fase (delta topo-fundo)
    {
      id: "FE14_separacao_fase",
      output: "separacao_fase_delta",
      formula_tex: "-(T_{topo} - T_{fundo})",
      formula_expr: "-(sep_fase_anel1_topo - sep_fase_anel2_fundo)",
      vars: [
        { campo: "sep_fase_anel1_topo", descricao: "Anel 1, topo (°C)" },
        { campo: "sep_fase_anel2_fundo", descricao: "Anel 2, fundo (°C)" },
      ],
      norma: "DNIT 384/2022-ME",
      nota:
        "Estabilidade à estocagem = PA fundo − PA topo (DNIT 384/2022-ME §6, " +
        "que substitui a DNER-ME 384/99 citada na DNIT 111). Limite DNIT " +
        "111/2009-EM Tab. 1: máx 9 °C em módulo. O limite de máx 5 °C (ABNT " +
        "NBR 15166) é o do CAP polímero (DNIT 129/2011-EM), não desta ficha.",
    },
    // #7 — RTFOT: % Penetração Original preservada
    {
      id: "FE14_pen_rtfot_pct",
      output: "penetracao_rtfot_pct",
      formula_tex:
        "\\frac{\\text{AVG}(p_1,p_2,p_3)}{\\text{pen. original}} \\times 100",
      formula_expr:
        "(pen_rtfot_r1 + pen_rtfot_r2 + pen_rtfot_r3) / 3 / penetracao_media * 100",
      vars: [
        { campo: "pen_rtfot_r1", descricao: "RTFOT leitura 1 (dmm)" },
        { campo: "pen_rtfot_r2", descricao: "RTFOT leitura 2 (dmm)" },
        { campo: "pen_rtfot_r3", descricao: "RTFOT leitura 3 (dmm)" },
        { campo: "penetracao_media", descricao: "Penetração original (#2)" },
      ],
      norma: "DNIT 111/2009-EM",
      nota:
        "Penetração (DNIT 155/2010-ME) no resíduo RTFOT (ABNT NBR " +
        "15235:2009) ÷ penetração original × 100. Limite mín 55 %. " +
        "Equivalente ASTM D2872.",
    },
    // #8 — RTFOT: Variação do Ponto de Amolecimento
    {
      id: "FE14_pa_rtfot_variacao",
      output: "variacao_pa_rtfot",
      formula_tex: "\\text{AVG}(a_1,a_2) - PA_{original}",
      formula_expr: "(pa_rtfot_anel1 + pa_rtfot_anel2) / 2 - ponto_amolecimento_media",
      vars: [
        { campo: "pa_rtfot_anel1", descricao: "RTFOT anel 1 (°C)" },
        { campo: "pa_rtfot_anel2", descricao: "RTFOT anel 2 (°C)" },
        { campo: "ponto_amolecimento_media", descricao: "PA original (#3)" },
      ],
      norma: "DNIT 111/2009-EM",
      nota:
        "Variação do ponto de amolecimento após envelhecimento RTFOT a " +
        "163 °C. Limite normativo: DNIT 111/2009-EM Tabela 1 — " +
        "'Variação do Ponto de Amolecimento, máx = 10 °C' (idêntico para " +
        "AB-8 e AB-22), medida por DNER-ME 247/94. Ver gate em " +
        "`FE14_pa_rtfot_status`. PA pela DNIT 131/2010-ME no resíduo " +
        "RTFOT (ABNT NBR 15235:2009); equivalente ASTM D2872. A Tab. 1 " +
        "cita DNER-ME 247/94, que no catálogo DNIT é o anel e bola de " +
        "material termoplástico de demarcação viária.",
    },
    // #8b — Status da variação do PA pós-RTFOT (gate normativo)
    {
      id: "FE14_pa_rtfot_status",
      output: "pa_rtfot_status",
      formula_tex: "|\\Delta PA_{RTFOT}| \\leq 10",
      formula_expr: "abs(variacao_pa_rtfot) <= lim_ab_delta_pa_rtfot_max_c ? 1 : 0",
      vars: [
        { campo: "variacao_pa_rtfot", descricao: "Variação do PA pós-RTFOT (°C) (#8)" },
        { campo: "lim_ab_delta_pa_rtfot_max_c", descricao: "Máximo da obra em módulo (limite_aceite; default 10 °C)" },
      ],
      norma: "DNIT 111/2009-EM",
      nota:
        "DNIT 111/2009-EM Tabela 1 (asfalto-borracha via úmida Terminal " +
        "Blending), linha 'Efeito do calor e do ar (RTFOT) a 163 °C → " +
        "Variação do Ponto de Amolecimento, máx': 10 °C para AB-8 e " +
        "AB-22. Aplicado sobre o módulo da variação (a norma limita a " +
        "magnitude do envelhecimento, em qualquer sentido). 1 = conforme.",
    },
    // #9 — RTFOT: % Recuperação Elástica Original preservada
    {
      id: "FE14_rec_el_rtfot_pct",
      output: "recuperacao_elastica_rtfot_pct",
      formula_tex:
        "\\frac{L_0 - \\text{AVG}(r_1,r_2,r_3)}{L_0} \\times 100 \\div RE_{original} \\times 100",
      formula_expr:
        "(rec_el_comprimento_inicial - ((rec_el_rtfot_r1 + rec_el_rtfot_r2 + rec_el_rtfot_r3) / 3)) / rec_el_comprimento_inicial * 100 / recuperacao_elastica_pct * 100",
      vars: [
        { campo: "rec_el_comprimento_inicial", descricao: "Comprimento pós-tração (cm)" },
        { campo: "rec_el_rtfot_r1", descricao: "RTFOT pós-justaposição 1 (cm)" },
        { campo: "rec_el_rtfot_r2", descricao: "RTFOT pós-justaposição 2 (cm)" },
        { campo: "rec_el_rtfot_r3", descricao: "RTFOT pós-justaposição 3 (cm)" },
        { campo: "recuperacao_elastica_pct", descricao: "Recuperação elástica original (#4)" },
      ],
      norma: "DNIT 111/2009-EM",
      nota:
        "RE (ABNT NBR 15086:2022) do resíduo RTFOT ÷ RE original × 100. " +
        "Limite mín 100 %.",
    },
    // #10 — RTFOT: Variação de Massa (%)
    {
      id: "FE14_variacao_massa",
      output: "variacao_massa_pct",
      formula_tex:
        "\\frac{\\frac{m_{1d}-m_{1a}}{m_{1a}} + \\frac{m_{2d}-m_{2a}}{m_{2a}}}{2} \\times 100",
      formula_expr:
        "(((massa_recip1_depois - massa_recip1_antes) / massa_recip1_antes * 100) + ((massa_recip2_depois - massa_recip2_antes) / massa_recip2_antes * 100)) / 2",
      vars: [
        { campo: "massa_recip1_antes", descricao: "Recipiente 1 antes (g)" },
        { campo: "massa_recip1_depois", descricao: "Recipiente 1 depois (g)" },
        { campo: "massa_recip2_antes", descricao: "Recipiente 2 antes (g)" },
        { campo: "massa_recip2_depois", descricao: "Recipiente 2 depois (g)" },
      ],
      norma: "ABNT NBR 15235:2009",
      nota:
        "Média das variações dos 2 frascos, sinal da NBR 15235 (perda " +
        "negativa, ganho positivo). Limite DNIT 111/2009-EM Tab. 1: máx 1 % " +
        "em módulo.",
    },
    // T-227 S3d.2 — status dos limites que só estavam em nota (DECISÃO-59). 1 = conforme; sem dado ou sem limite = null.
    {
      id: "FE14_pen_status",
      output: "pen_status",
      formula_expr:
        "penetracao_media >= lim_ab_pen_min_dmm && penetracao_media <= lim_ab_pen_max_dmm ? 1 : 0",
      vars: [
        { campo: "penetracao_media", descricao: "Penetração média (#2)" },
        { campo: "lim_ab_pen_min_dmm", descricao: "Mínimo da obra (default 30 dmm)" },
        { campo: "lim_ab_pen_max_dmm", descricao: "Máximo da obra (default 70 dmm)" },
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota: "Penetração média entre lim_ab_pen_min_dmm e _max_dmm (default 30–70 dmm, AB-8 e AB-22).",
    },
    {
      id: "FE14_fulgor_status",
      output: "fulgor_status",
      formula_expr: "ponto_fulgor_corrigido >= lim_ab_fulgor_min_c ? 1 : 0",
      vars: [
        { campo: "ponto_fulgor_corrigido", descricao: "Ponto de fulgor corrigido (#5)" },
        { campo: "lim_ab_fulgor_min_c", descricao: "Mínimo da obra (default 235 °C)" },
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota: "Ponto de fulgor corrigido ≥ lim_ab_fulgor_min_c (default 235 °C).",
    },
    {
      id: "FE14_sep_fase_status",
      output: "sep_fase_status",
      formula_expr: "abs(separacao_fase_delta) <= lim_ab_separacao_fase_max_c ? 1 : 0",
      vars: [
        { campo: "separacao_fase_delta", descricao: "Separação de fase (#6)" },
        { campo: "lim_ab_separacao_fase_max_c", descricao: "Máximo da obra em módulo (default 9 °C)" },
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota: "Separação de fase em módulo ≤ lim_ab_separacao_fase_max_c (default 9 °C; DNIT 111/2009-EM, não os 5 °C do CAP polímero).",
    },
    {
      id: "FE14_pen_retida_status",
      output: "pen_retida_status",
      formula_expr: "penetracao_rtfot_pct >= lim_ab_pen_retida_min_pct ? 1 : 0",
      vars: [
        { campo: "penetracao_rtfot_pct", descricao: "Penetração retida pós-RTFOT (#7)" },
        { campo: "lim_ab_pen_retida_min_pct", descricao: "Mínimo da obra (default 55 %)" },
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota: "Penetração retida pós-RTFOT ≥ lim_ab_pen_retida_min_pct (default 55 %).",
    },
    {
      id: "FE14_rec_el_rtfot_status",
      output: "rec_el_rtfot_status",
      formula_expr: "recuperacao_elastica_rtfot_pct >= lim_ab_rec_elastica_rtfot_min_pct ? 1 : 0",
      vars: [
        { campo: "recuperacao_elastica_rtfot_pct", descricao: "RE pós-RTFOT sobre a original (#9)" },
        { campo: "lim_ab_rec_elastica_rtfot_min_pct", descricao: "Mínimo da obra (default 100 %)" },
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota: "Recuperação elástica pós-RTFOT (sobre a original) ≥ lim_ab_rec_elastica_rtfot_min_pct (default 100 %).",
    },
    {
      id: "FE14_massa_status",
      output: "massa_status",
      formula_expr: "abs(variacao_massa_pct) <= lim_ab_perda_massa_max_pct ? 1 : 0",
      vars: [
        { campo: "variacao_massa_pct", descricao: "Variação de massa pós-RTFOT (#10)" },
        { campo: "lim_ab_perda_massa_max_pct", descricao: "Máximo da obra em módulo (default 1 %)" },
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota: "Variação de massa pós-RTFOT em módulo ≤ lim_ab_perda_massa_max_pct (default 1 %).",
    },
    {
      id: "FE14_avaliados",
      output: "fe14_avaliados",
      label: "Ensaios avaliados (quantidade)",
      formula_expr: "sum(" + FE14_STATUS.map((s) => `${s} * 0 + 1`).join(", ") + ")",
      vars: FE14_STATUS.map((s) => ({ campo: s, descricao: "Status parcial" })),
      norma: "DNIT 111/2009-EM Tab. 1",
      nota: `Quantos dos ${FE14_STATUS.length} status têm resultado (ensaio lançado, tipo_ab e limite presentes). DECISÃO-62.`,
    },
    {
      id: "FE14_status_geral",
      output: "fe14_status",
      label: "Conformidade da caracterização (FE14)",
      // Sem tipo_ab válido o `==` dá null e o ternário fica vazio: os 3 status por tipo
      // (viscosidade, PA, recuperação) não foram julgados, então a ficha não aprova.
      formula_expr:
        `(tipo_ab == "AB_8" || tipo_ab == "AB_22") ? ` +
        `(fe14_avaliados > 0 ? min(${FE14_STATUS.join(", ")}) : 0 / 0) : 0 / 0`,
      vars: [
        { campo: "fe14_avaliados", descricao: "Quantidade de status avaliados" },
        ...FE14_STATUS.map((s) => ({ campo: s, descricao: "Status parcial" })),
      ],
      norma: "DNIT 111/2009-EM Tab. 1",
      nota:
        "Só os ensaios lançados contam (DECISÃO-62): 0 se algum status disponível for reprovado; " +
        "1 se todos os disponíveis forem conformes; vazio se nenhum foi ensaiado.",
    },
  ],
  outputs_principais: [
    "penetracao_media",
    "ponto_amolecimento_media",
    "recuperacao_elastica_pct",
    "visc_175_status",
    "pa_status",
    "rec_el_status",
    "pen_index",
    "fe14_status",
    "fe14_avaliados",
  ],
});
