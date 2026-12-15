/**
 * FE15 — Caracterização de Ligante Betuminoso: CAP Polímero 60/85 (T-40.NN.4, Wave 2).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §2 (inventário Wave 2)
 * Especificação: DNIT 129/2011-EM.
 *
 * Cimento Asfáltico de Petróleo modificado por polímero elastomérico
 * (SBS), classe 60/85. Mesma família estrutural de FE14/FE16/FE17/FE28/FE29
 * — difere de FE14 por ter **3 leituras de viscosidade** (135°C/150°C/177°C
 * — perfil completo de usinagem/compactação) em vez de 1 única temperatura.
 *
 * Normas: DNIT 129/2011-EM (especificação, Tab. 1); métodos
 *   - ABNT NBR 15184:2021 — Viscosidade Brookfield (CAP modificado)
 *   - DNIT 155/2010-ME    — Penetração (equivalente ABNT NBR 6576:2007)
 *   - DNIT 131/2010-ME    — Ponto de amolecimento (equivalente ABNT NBR 6560:2016)
 *   - DNIT 130/2010-ME    — Recuperação elástica a 20 cm (equivalente ABNT NBR 15086:2022)
 *   - ABNT NBR 11341:2014 — Ponto de fulgor (vaso aberto Cleveland)
 *   - ABNT NBR 15166      — Separação de fase (edição a conferir)
 *   - ABNT NBR 15235:2009 — RTFOT (equivalente ASTM D2872)
 *
 * **12 fórmulas**:
 *
 *   #1  viscosidade_135_media       = AVERAGE(H,I,J)                    NBR 15184:2021 (máx. 3000 cP)
 *   #2  viscosidade_150_media       = AVERAGE(H,I,J)                    NBR 15184:2021 (máx. 2000 cP)
 *   #3  viscosidade_177_media       = AVERAGE(H,I,J)                    NBR 15184:2021 (máx. 1000 cP)
 *   #4  penetracao_media            = AVERAGE(H,I,J)                    DNIT 155/2010-ME
 *   #5  ponto_amolecimento_media    = AVERAGE(anel1,anel2)              DNIT 131/2010-ME
 *   #6  recuperacao_elastica_pct    = (L0-((r1+r2+r3)/3))/L0*100        DNIT 130/2010-ME
 *   #7  ponto_fulgor_corrigido      = leitura + 0.25*(101.3-pressao)    NBR 11341:2014
 *   #8  separacao_fase_delta        = -(anel1_topo - anel2_fundo)       DNIT 129/2011-EM Tab. 1
 *   #9  penetracao_rtfot_pct        = AVERAGE(H,I,J)/penetracao_media*100  DNIT 129/2011-EM
 *   #10 variacao_pa_rtfot           = AVERAGE(anel1,anel2) - pa_media   DNIT 129/2011-EM
 *   #11 recuperacao_elastica_rtfot_pct = rec_el_rtfot/rec_el_media*100  DNIT 129/2011-EM
 *   #12 variacao_massa_pct          = média das 2 variações percentuais NBR 15235:2009
 *
 * **Null propagation:** `_safe_eval` propaga `null` automaticamente quando
 * uma variável está ausente — os guardas `IF(H="","",...)` /
 * `IF(H>0,...,"N/A")` (blank-guards) não
 * precisam ser portados; o resultado já é `null` sem input.
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

/** Status parciais que compõem `fe15_status` (T-227 S3d.2). */
const FE15_STATUS = [
  "visc_135_status",
  "visc_150_status",
  "visc_177_status",
  "pen_status",
  "pa_status",
  "rec_el_status",
  "fulgor_status",
  "sep_fase_status",
  "pen_retida_status",
  "pa_rtfot_status",
  "rec_el_retida_status",
  "massa_status",
] as const;

// ----------------------------------------------------------------------------
// Catálogo FE15 — const única exportada
// ----------------------------------------------------------------------------

export const FE15_CAP_POLIMERO_6085: FichaSpec = comFaixas({
  fe_code: "FE15",
  familia: "ligantes",
  titulo: "Caracterização de Ligante Betuminoso — CAP Polímero 60/85",
  norma_principal: "DNIT 129/2011-EM",
  descricao_brief:
    "Caracterização reológica do CAP Polímero 60/85: viscosidade (3 " +
    "temperaturas), penetração, ponto de amolecimento, recuperação " +
    "elástica, ponto de fulgor, separação de fase e efeitos RTFOT.",
  regras_r: ["R11", "R12", "R13", "R14", "R15", "R16", "R17", "R18", "R19"],
  atributos: [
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
    // === Viscosidade Brookfield 135°C, Spindle 21 / 20 RPM (limite 900-1800 cP) ===
    {
      name: "visc_135_r1",
      label: "Viscosidade 135°C leitura 1 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip: "ABNT NBR 15184:2021. Spindle 21, 20 rpm, 135 °C. Máx 3000 cP (DNIT 129/2011-EM).",
    },
    {
      name: "visc_135_r2",
      label: "Viscosidade 135°C leitura 2 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
    },
    {
      name: "visc_135_r3",
      label: "Viscosidade 135°C leitura 3 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
    },
    // === Viscosidade Brookfield 150°C, Spindle 21 / 50 RPM (limite máx. 1500 cP) ===
    {
      name: "visc_150_r1",
      label: "Viscosidade 150°C leitura 1 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip: "ABNT NBR 15184:2021. Spindle 21, 50 rpm, 150 °C. Máx 2000 cP (DNIT 129/2011-EM).",
    },
    {
      name: "visc_150_r2",
      label: "Viscosidade 150°C leitura 2 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
    },
    {
      name: "visc_150_r3",
      label: "Viscosidade 150°C leitura 3 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
    },
    // === Viscosidade Brookfield 177°C, Spindle 21 / 100 RPM (limite máx. 1000 cP) ===
    {
      name: "visc_177_r1",
      label: "Viscosidade 177°C leitura 1 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip: "ABNT NBR 15184:2021. Spindle 21, 100 rpm, 177 °C. Máx 1000 cP (DNIT 129/2011-EM).",
    },
    {
      name: "visc_177_r2",
      label: "Viscosidade 177°C leitura 2 (cP)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
    },
    {
      name: "visc_177_r3",
      label: "Viscosidade 177°C leitura 3 (cP)",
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
      tooltip: "DNIT 155/2010-ME. 25 °C, 100 g, 5 s. Limite 40–70 (DNIT 129/2011-EM).",
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Réplica fora da faixa esperada (40-70 dmm). Confirme o valor.",
          regra: (ctx) => {
            const v = Number(ctx.value);
            return v >= 20 && v <= 90;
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
      tooltip: "DNIT 131/2010-ME. Banho 5 ± 1 °C / 15 min. Mín 60 °C (DNIT 129/2011-EM).",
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
      default: 20,
      min: 0,
      max: 50,
      decimals: 1,
      tooltip: "DNIT 130/2010-ME. Alongamento 20 cm (DNIT 129/2011-EM Tab. 1).",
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
      tooltip: "ABNT NBR 15166 (edição a conferir). Separação de fase, máx 5 °C (DNIT 129/2011-EM).",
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
      tooltip: "ABNT NBR 15235:2009 (equivalente ASTM D2872). Mín 60 % (DNIT 129/2011-EM).",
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
      tooltip: "Limite de variação: -5 a +7°C (DNIT 129/2011-EM Tab. 1).",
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
      tooltip: "DNIT 130/2010-ME no resíduo RTFOT. Mín 80 % (DNIT 129/2011-EM).",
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
      tooltip: "ABNT NBR 15235:2009. 163 °C, 85 min. Máx 1,0 % (DNIT 129/2011-EM).",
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
    // #1 — Viscosidade 135°C, média (3 leituras)
    {
      id: "FE15_visc_135_media",
      output: "viscosidade_135_media",
      formula_tex: "\\frac{v_1+v_2+v_3}{3}",
      formula_expr: "(visc_135_r1 + visc_135_r2 + visc_135_r3) / 3",
      vars: [
        { campo: "visc_135_r1", descricao: "Leitura 1 (cP)" },
        { campo: "visc_135_r2", descricao: "Leitura 2 (cP)" },
        { campo: "visc_135_r3", descricao: "Leitura 3 (cP)" },
      ],
      norma: "ABNT NBR 15184:2021",
      nota:
        "Spindle 21, 20 rpm. Limite DNIT 129/2011-EM Tab. 1: máx 3000 cP. A " +
        "faixa 900–1800 cP é referência interna, sem lastro na norma citada. Média de 3 leituras: " +
        "conferir na íntegra da ABNT NBR 15184:2021 (a ficha descreve 1 " +
        "medição de 5 min por temperatura).",
    },
    // #2 — Viscosidade 150°C, média (3 leituras)
    {
      id: "FE15_visc_150_media",
      output: "viscosidade_150_media",
      formula_tex: "\\frac{v_1+v_2+v_3}{3}",
      formula_expr: "(visc_150_r1 + visc_150_r2 + visc_150_r3) / 3",
      vars: [
        { campo: "visc_150_r1", descricao: "Leitura 1 (cP)" },
        { campo: "visc_150_r2", descricao: "Leitura 2 (cP)" },
        { campo: "visc_150_r3", descricao: "Leitura 3 (cP)" },
      ],
      norma: "ABNT NBR 15184:2021",
      nota:
        "Spindle 21, 50 rpm. Limite DNIT 129/2011-EM Tab. 1: máx 2000 cP.",
    },
    // #3 — Viscosidade 177°C, média (3 leituras)
    {
      id: "FE15_visc_177_media",
      output: "viscosidade_177_media",
      formula_tex: "\\frac{v_1+v_2+v_3}{3}",
      formula_expr: "(visc_177_r1 + visc_177_r2 + visc_177_r3) / 3",
      vars: [
        { campo: "visc_177_r1", descricao: "Leitura 1 (cP)" },
        { campo: "visc_177_r2", descricao: "Leitura 2 (cP)" },
        { campo: "visc_177_r3", descricao: "Leitura 3 (cP)" },
      ],
      norma: "ABNT NBR 15184:2021",
      nota: "Spindle 21, 100 RPM. Limite: máx. 1000 cP (DNIT 129/2011-EM Tab. 1).",
    },
    // #4 — Penetração média (3 réplicas)
    {
      id: "FE15_pen_media",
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
        "25 °C, 100 g, 5 s; média de ≥ 3, arredondada à unidade; amplitude " +
        "≤ 2 (0–49) ou ≤ 4 (50–149). Limite DNIT 129/2011-EM Tab. 1: 40–70. " +
        "Equivalente ABNT NBR 6576:2007.",
    },
    // #5 — Ponto de Amolecimento médio (2 anéis)
    {
      id: "FE15_pa_media",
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
        "129/2011-EM Tab. 1: mín 60 °C. Equivalente ABNT NBR 6560:2016.",
    },
    // IST (Pfeiffer & Van Doormaal) — política do cliente, asfalto 01
    {
      id: "FE15_pen_index",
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
        "convencional); a faixa da DNIT 129/2011-EM Tab. 1 fica a conferir. Penetração nula ou ausente → null. " +
        "Adicionado em 2026-10 (T-187).",
    },
    // #6 — Recuperação Elástica (%)
    {
      id: "FE15_recuperacao_elastica",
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
      norma: "DNIT 130/2010-ME",
      nota:
        "25 °C, alongamento 20 cm (default do campo), média de 3. Limite " +
        "DNIT 129/2011-EM Tab. 1: mín 85 %. ABNT NBR 15086:2022 é o método " +
        "equivalente, com alongamento padrão de 10 cm.",
    },
    // #7 — Ponto de Fulgor corrigido (pressão barométrica)
    {
      id: "FE15_ponto_fulgor",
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
        " Limite mín 235 °C (DNIT 129/2011-EM Tab. 1). Correção barométrica " +
        "0,25 × (101,3 − P) a conferir na íntegra da ABNT NBR 11341:2014.",
    },
    // #8 — Separação de Fase (delta topo-fundo)
    {
      id: "FE15_separacao_fase",
      output: "separacao_fase_delta",
      formula_tex: "-(T_{topo} - T_{fundo})",
      formula_expr: "-(sep_fase_anel1_topo - sep_fase_anel2_fundo)",
      vars: [
        { campo: "sep_fase_anel1_topo", descricao: "Anel 1, topo (°C)" },
        { campo: "sep_fase_anel2_fundo", descricao: "Anel 2, fundo (°C)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota:
        "Diferença de PA topo × fundo pelo método ABNT NBR 15166 (edição a " +
        "conferir no catálogo ABNT/PCT). Limite DNIT 129/2011-EM Tab. 1: máx " +
        "5 °C em módulo.",
    },
    // #9 — RTFOT: % Penetração Original preservada
    {
      id: "FE15_pen_rtfot_pct",
      output: "penetracao_rtfot_pct",
      formula_tex:
        "\\frac{\\text{AVG}(p_1,p_2,p_3)}{\\text{pen. original}} \\times 100",
      formula_expr:
        "(pen_rtfot_r1 + pen_rtfot_r2 + pen_rtfot_r3) / 3 / penetracao_media * 100",
      vars: [
        { campo: "pen_rtfot_r1", descricao: "RTFOT leitura 1 (dmm)" },
        { campo: "pen_rtfot_r2", descricao: "RTFOT leitura 2 (dmm)" },
        { campo: "pen_rtfot_r3", descricao: "RTFOT leitura 3 (dmm)" },
        { campo: "penetracao_media", descricao: "Penetração original (#4)" },
      ],
      norma: "DNIT 129/2011-EM",
      nota:
        "Penetração (DNIT 155/2010-ME) no resíduo RTFOT (ABNT NBR " +
        "15235:2009) ÷ original × 100. Limite mín 60 %. Equivalente ASTM D2872.",
    },
    // #10 — RTFOT: Variação do Ponto de Amolecimento
    {
      id: "FE15_pa_rtfot_variacao",
      output: "variacao_pa_rtfot",
      formula_tex: "\\text{AVG}(a_1,a_2) - PA_{original}",
      formula_expr: "(pa_rtfot_anel1 + pa_rtfot_anel2) / 2 - ponto_amolecimento_media",
      vars: [
        { campo: "pa_rtfot_anel1", descricao: "RTFOT anel 1 (°C)" },
        { campo: "pa_rtfot_anel2", descricao: "RTFOT anel 2 (°C)" },
        { campo: "ponto_amolecimento_media", descricao: "PA original (#5)" },
      ],
      norma: "DNIT 129/2011-EM",
      nota:
        "PA (DNIT 131/2010-ME) do resíduo RTFOT − PA original. Limite DNIT " +
        "129/2011-EM Tab. 1: −5 a +7 °C. Equivalente ASTM D2872.",
    },
    // #11 — RTFOT: % Recuperação Elástica Original preservada
    {
      id: "FE15_rec_el_rtfot_pct",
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
        { campo: "recuperacao_elastica_pct", descricao: "Recuperação elástica original (#6)" },
      ],
      norma: "DNIT 129/2011-EM",
      nota:
        "Substitui ABNT NBR 15086 (pós-RTFOT), norma anterior. " +
        "RE (DNIT 130/2010-ME) do resíduo RTFOT ÷ RE original × 100. Limite " +
        "mín 80 %.",
    },
    // #12 — RTFOT: Variação de Massa (%)
    {
      id: "FE15_variacao_massa",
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
        "Média dos 2 frascos, sinal da NBR 15235 (perda negativa). A DNIT " +
        "129/2011-EM Obs. (1) define com sinal oposto (perda positiva); o " +
        "limite máx 1,0 % vale para o módulo.",
    },
    // T-227 S3d.2 — status por parâmetro (DECISÃO-59), lendo lim_cap6085_*. 1 = conforme; sem dado ou sem limite = null.
    {
      id: "FE15_visc_135_status",
      output: "visc_135_status",
      formula_expr: "viscosidade_135_media <= lim_cap6085_visc_135_max_cp ? 1 : 0",
      vars: [
        { campo: "viscosidade_135_media", descricao: "Viscosidade 135 °C média (#1)" },
        { campo: "lim_cap6085_visc_135_max_cp", descricao: "Máximo da obra (default 3000 cP)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Viscosidade a 135 °C ≤ lim_cap6085_visc_135_max_cp (default 3000 cP).",
    },
    {
      id: "FE15_visc_150_status",
      output: "visc_150_status",
      formula_expr: "viscosidade_150_media <= lim_cap6085_visc_150_max_cp ? 1 : 0",
      vars: [
        { campo: "viscosidade_150_media", descricao: "Viscosidade 150 °C média (#2)" },
        { campo: "lim_cap6085_visc_150_max_cp", descricao: "Máximo da obra (default 2000 cP)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Viscosidade a 150 °C ≤ lim_cap6085_visc_150_max_cp (default 2000 cP).",
    },
    {
      id: "FE15_visc_177_status",
      output: "visc_177_status",
      formula_expr: "viscosidade_177_media <= lim_cap6085_visc_177_max_cp ? 1 : 0",
      vars: [
        { campo: "viscosidade_177_media", descricao: "Viscosidade 177 °C média (#3)" },
        { campo: "lim_cap6085_visc_177_max_cp", descricao: "Máximo da obra (default 1000 cP)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Viscosidade a 177 °C ≤ lim_cap6085_visc_177_max_cp (default 1000 cP).",
    },
    {
      id: "FE15_pen_status",
      output: "pen_status",
      formula_expr:
        "penetracao_media >= lim_cap6085_pen_min_dmm && penetracao_media <= lim_cap6085_pen_max_dmm ? 1 : 0",
      vars: [
        { campo: "penetracao_media", descricao: "Penetração média (#4)" },
        { campo: "lim_cap6085_pen_min_dmm", descricao: "Mínimo da obra (default 40 dmm)" },
        { campo: "lim_cap6085_pen_max_dmm", descricao: "Máximo da obra (default 70 dmm)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Penetração média entre lim_cap6085_pen_min_dmm e _max_dmm (default 40–70 dmm).",
    },
    {
      id: "FE15_pa_status",
      output: "pa_status",
      formula_expr: "ponto_amolecimento_media >= lim_cap6085_pa_min_c ? 1 : 0",
      vars: [
        { campo: "ponto_amolecimento_media", descricao: "PA médio (#5)" },
        { campo: "lim_cap6085_pa_min_c", descricao: "Mínimo da obra (default 60 °C)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Ponto de amolecimento médio ≥ lim_cap6085_pa_min_c (default 60 °C).",
    },
    {
      id: "FE15_rec_el_status",
      output: "rec_el_status",
      formula_expr: "recuperacao_elastica_pct >= lim_cap6085_rec_elastica_min_pct ? 1 : 0",
      vars: [
        { campo: "recuperacao_elastica_pct", descricao: "Recuperação elástica (#6)" },
        { campo: "lim_cap6085_rec_elastica_min_pct", descricao: "Mínimo da obra (default 85 %)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Recuperação elástica a 25 °C ≥ lim_cap6085_rec_elastica_min_pct (default 85 %).",
    },
    {
      id: "FE15_fulgor_status",
      output: "fulgor_status",
      formula_expr: "ponto_fulgor_corrigido >= lim_cap6085_fulgor_min_c ? 1 : 0",
      vars: [
        { campo: "ponto_fulgor_corrigido", descricao: "Ponto de fulgor corrigido (#7)" },
        { campo: "lim_cap6085_fulgor_min_c", descricao: "Mínimo da obra (default 235 °C)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Ponto de fulgor corrigido ≥ lim_cap6085_fulgor_min_c (default 235 °C).",
    },
    {
      id: "FE15_sep_fase_status",
      output: "sep_fase_status",
      formula_expr: "abs(separacao_fase_delta) <= lim_cap6085_separacao_fase_max_c ? 1 : 0",
      vars: [
        { campo: "separacao_fase_delta", descricao: "Separação de fase (#8)" },
        { campo: "lim_cap6085_separacao_fase_max_c", descricao: "Máximo da obra em módulo (default 5 °C)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Separação de fase em módulo ≤ lim_cap6085_separacao_fase_max_c (default 5 °C).",
    },
    {
      id: "FE15_pen_retida_status",
      output: "pen_retida_status",
      formula_expr: "penetracao_rtfot_pct >= lim_cap6085_pen_retida_min_pct ? 1 : 0",
      vars: [
        { campo: "penetracao_rtfot_pct", descricao: "Penetração retida pós-RTFOT (#9)" },
        { campo: "lim_cap6085_pen_retida_min_pct", descricao: "Mínimo da obra (default 60 %)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Penetração retida pós-RTFOT ≥ lim_cap6085_pen_retida_min_pct (default 60 %).",
    },
    {
      id: "FE15_pa_rtfot_status",
      output: "pa_rtfot_status",
      formula_expr:
        "variacao_pa_rtfot >= lim_cap6085_delta_pa_rtfot_min_c && variacao_pa_rtfot <= lim_cap6085_delta_pa_rtfot_max_c ? 1 : 0",
      vars: [
        { campo: "variacao_pa_rtfot", descricao: "Variação do PA pós-RTFOT (#10)" },
        { campo: "lim_cap6085_delta_pa_rtfot_min_c", descricao: "Mínimo da obra, com sinal (default −5 °C)" },
        { campo: "lim_cap6085_delta_pa_rtfot_max_c", descricao: "Máximo da obra, com sinal (default +7 °C)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota:
        "Variação do PA pós-RTFOT com sinal, entre lim_cap6085_delta_pa_rtfot_min_c e _max_c " +
        "(default −5 a +7 °C; DECISÃO-61). Não é módulo.",
    },
    {
      id: "FE15_rec_el_retida_status",
      output: "rec_el_retida_status",
      formula_expr: "recuperacao_elastica_rtfot_pct >= lim_cap6085_rec_elastica_retida_min_pct ? 1 : 0",
      vars: [
        { campo: "recuperacao_elastica_rtfot_pct", descricao: "RE retida pós-RTFOT (#11)" },
        { campo: "lim_cap6085_rec_elastica_retida_min_pct", descricao: "Mínimo da obra (default 80 %)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Recuperação elástica retida pós-RTFOT ≥ lim_cap6085_rec_elastica_retida_min_pct (default 80 %).",
    },
    {
      id: "FE15_massa_status",
      output: "massa_status",
      formula_expr: "abs(variacao_massa_pct) <= lim_cap6085_perda_massa_max_pct ? 1 : 0",
      vars: [
        { campo: "variacao_massa_pct", descricao: "Variação de massa pós-RTFOT (#12)" },
        { campo: "lim_cap6085_perda_massa_max_pct", descricao: "Máximo da obra em módulo (default 1 %)" },
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: "Variação de massa pós-RTFOT em módulo ≤ lim_cap6085_perda_massa_max_pct (default 1 %).",
    },
    {
      id: "FE15_avaliados",
      output: "fe15_avaliados",
      label: "Ensaios avaliados (quantidade)",
      formula_expr: "sum(" + FE15_STATUS.map((s) => `${s} * 0 + 1`).join(", ") + ")",
      vars: FE15_STATUS.map((s) => ({ campo: s, descricao: "Status parcial" })),
      norma: "DNIT 129/2011-EM Tab. 1",
      nota: `Quantos dos ${FE15_STATUS.length} status têm resultado (ensaio lançado e limite presente). DECISÃO-62.`,
    },
    {
      id: "FE15_status_geral",
      output: "fe15_status",
      label: "Conformidade da caracterização (FE15)",
      formula_expr: `fe15_avaliados > 0 ? min(${FE15_STATUS.join(", ")}) : 0 / 0`,
      vars: [
        { campo: "fe15_avaliados", descricao: "Quantidade de status avaliados" },
        ...FE15_STATUS.map((s) => ({ campo: s, descricao: "Status parcial" })),
      ],
      norma: "DNIT 129/2011-EM Tab. 1",
      nota:
        "Só os ensaios lançados contam (DECISÃO-62): 0 se algum status disponível for reprovado; " +
        "1 se todos os disponíveis forem conformes; vazio se nenhum foi ensaiado.",
    },
  ],
  outputs_principais: [
    "penetracao_media",
    "ponto_amolecimento_media",
    "recuperacao_elastica_pct",
    "pen_index",
    "fe15_status",
    "fe15_avaliados",
  ],
});
