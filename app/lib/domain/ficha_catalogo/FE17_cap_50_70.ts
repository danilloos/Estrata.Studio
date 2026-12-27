/**
 * FE17 — Caracterização CAP 50/70 (T-40.0).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §5.2
 *
 * Cimento Asfáltico de Petróleo (CAP) 50/70 = ligante betuminoso cuja
 * penetração normalizada (25°C, 100g, 5s) cai na faixa 50–70 dmm.
 *
 * Faz parte do Wave 1 (7 FEs críticos). Família `ligantes`, etapa `laboratorio`.
 * Normas: DNIT 095/2006-EM (especificação CAP 50/70); métodos
 *   - DNIT 155/2010-ME     — Penetração (3 determinações; equivalente ABNT NBR 6576:2007)
 *   - DNIT 131/2010-ME     — Ponto de amolecimento (anel e bola, 2 determinações;
 *                            equivalente ABNT NBR 6560:2016)
 *   - ABNT NBR 6293:2015   — Ductilidade (3 corpos de prova, 25 °C, 5 cm/min; equivalente ASTM D113)
 *   - ABNT NBR 15235:2009  — RTFOT (equivalente ASTM D2872)
 *   - IST                  — DNIT 095/2006-EM Tab. 1 Obs. (1) (Pfeiffer & Van Doormaal, 1955)
 *
 * **18 fórmulas** (as 9 primeiras da T-40.0; as 9 últimas da T-187, SPECS
 * §Qualidade-Formulas-R3 §7 — Brookfield, fulgor e pós-RTFOT, DNIT 095/2006-EM
 * Tab. 1 coluna CAP 50/70):
 *
 *   #1 penetracao_media              = (r1+r2+r3)/3                    DNIT 155/2010-ME
 *   #2 penetracao_desvio_abs         = max(r) − min(r) (amplitude)     DNIT 155/2010-ME Tab. 3
 *   #3 ponto_amolecimento_media      = (r1+r2)/2                       DNIT 131/2010-ME
 *   #4 ponto_amolecimento_desvio_abs = |pa1 − pa2|                     DNIT 131/2010-ME §5.4.1 k
 *   #5 rtfot_amolecimento_ajustado   = PA pós-RTFOT − PA original médio  DNIT 095/2006-EM
 *   #6 rtfot_delta_pa                = pa_pos − pa_pre                 DNIT 095/2006-EM
 *   #7 ductilidade_media             = (d1+d2+d3)/3                    ABNT NBR 6293:2015
 *   #8 rtfot_perda_massa_pct         = média da variação dos 2 frascos  ABNT NBR 15235:2009
 *   #9 penetracao_index_PI           = IST da DNIT 095/2006-EM Tab. 1 Obs. (1)
 *  #10-12 visc_135/150/177_status    = Brookfield (cP) ≥ 274 / ≥ 112 / 57–285
 *  #13 fulgor_status                 = fulgor ≥ 235 °C (NBR 11341)
 *  #14 pen_rtfot_media               = média da penetração pós-RTFOT
 *  #15 pen_retida_pct                = pen pós-RTFOT / pen original × 100 (Tab. 1 nota (3))
 *  #16 pen_retida_status             = penetração retida ≥ 55 %
 *  #17 duct_rtfot_media              = média da ductilidade pós-RTFOT
 *  #18 duct_rtfot_status             = ductilidade pós-RTFOT ≥ 20 cm
 *
 * Implementação: cada fórmula é uma `Formula` conforme `_types.ts`.
 * A UI (assistente e grade de fichas) lê este catálogo e gera campos dinâmicos.
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

/** Status parciais que compõem `fe17_status` (T-227 S3d.2). */
const FE17_STATUS = [
  "visc_135_status",
  "visc_150_status",
  "visc_177_status",
  "fulgor_status",
  "pen_retida_status",
  "duct_rtfot_status",
  "pen_status",
  "pa_status",
  "duct_status",
  "ist_status",
  "perda_massa_status",
  "delta_pa_rtfot_status",
] as const;

// ----------------------------------------------------------------------------
// Catálogo FE17 — const única exportada
// ----------------------------------------------------------------------------

const FE17_BASE: FichaSpec = {
  fe_code: "FE17",
  familia: "ligantes",
  titulo: "Caracterização CAP 50/70",
  norma_principal: "DNIT 095/2006-EM",
  descricao_brief:
    "Caracterização reológica do Cimento Asfáltico de Petróleo 50/70. " +
    "Penetração, ponto de amolecimento, ductilidade, RTFOT, viscosidade Brookfield, " +
    "ponto de fulgor, penetração retida e ductilidade pós-RTFOT e " +
    "índice de susceptibilidade térmica (IST).",
  regras_r: ["R-FE17-pen-range", "R-FE17-pa-range"],
  atributos: [
    {
      name: "amostra_identificacao",
      label: "Identificação da amostra",
      tipo: "text",
      required: true,
      tooltip: "Ex.: Lote 2026/001 do fornecedor.",
      placeholder: "Lote 2026/001",
    },
    {
      name: "fornecedor",
      label: "Fornecedor",
      tipo: "text",
      required: true,
      placeholder: "Petrobras / Refinaria ABC",
    },
    {
      name: "temperatura_ensaio",
      label: "Temperatura de ensaio (°C)",
      tipo: "number",
      required: true,
      default: 25,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip: "Padrão 25°C para penetração e ductilidade.",
    },
    {
      name: "metodo_penetracao",
      label: "Método de penetração",
      tipo: "select",
      required: true,
      // Default corrigido em 2026-10 (T-182) — antes: "MUFLA".
      // Opção MUFLA removida em 2026-10 (T-187): sem respaldo na DNIT
      // 155/2010-ME nem na ABNT NBR 6576:2007 (0 fichas gravadas, sem legado).
      // DNIT 155/2010-ME §4 d e §5.3 c exigem banho d'água ± 0,1 °C.
      default: "BANHO_AGUA",
      options: [
        {
          value: "BANHO_AGUA",
          label: "Banho d'água",
          tooltip: "DNIT 155/2010-ME §4 d e §5.3 c: banho d'água ± 0,1 °C.",
        },
      ],
    },
  ],
  resultado_bruto: [
    // === Penetração (3 réplicas, dmm) ===
    {
      name: "penetracao_r1",
      banda: "Penetração",
      label: "Penetração réplica 1 (dmm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 500,
      decimals: 1,
      tooltip: "DNIT 155/2010-ME. 25 °C, 100 g, 5 s. Faixa 50–70 (DNIT 095/2006-EM).",
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem:
            "Réplica fora da faixa esperada para CAP 50/70 (50-70 dmm). Confirme o valor.",
          regra: (ctx) => {
            const v = Number(ctx.value);
            return v >= 30 && v <= 90;
          },
        },
      ],
    },
    {
      name: "penetracao_r2",
      banda: "Penetração",
      label: "Penetração réplica 2 (dmm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 500,
      decimals: 1,
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Réplica fora da faixa esperada para CAP 50/70.",
          regra: (ctx) => {
            const v = Number(ctx.value);
            return v >= 30 && v <= 90;
          },
        },
      ],
    },
    {
      name: "penetracao_r3",
      banda: "Penetração",
      label: "Penetração réplica 3 (dmm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 500,
      decimals: 1,
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Réplica fora da faixa esperada para CAP 50/70.",
          regra: (ctx) => {
            const v = Number(ctx.value);
            return v >= 30 && v <= 90;
          },
        },
      ],
    },
    // === Ponto de amolecimento (2 determinações, °C) ===
    {
      name: "pa_r1",
      banda: "Ponto de amolecimento",
      label: "Ponto amolecimento det. 1 (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip: "DNIT 131/2010-ME (anel e bola). Mín 46 °C (DNIT 095/2006-EM).",
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Ponto de amolecimento fora da faixa de leitura plausível (40–60°C); confira a réplica.",
          regra: (ctx) => {
            const v = Number(ctx.value);
            return v >= 40 && v <= 60;
          },
        },
      ],
    },
    {
      name: "pa_r2",
      banda: "Ponto de amolecimento",
      label: "Ponto amolecimento det. 2 (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Ponto de amolecimento fora da faixa de leitura plausível (40–60°C); confira a réplica.",
          regra: (ctx) => {
            const v = Number(ctx.value);
            return v >= 40 && v <= 60;
          },
        },
      ],
    },
    // === Ductilidade (3 corpos de prova, cm) ===
    {
      name: "ductilidade_d1",
      banda: "Ductilidade",
      label: "Ductilidade corpo 1 (cm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip:
        "ABNT NBR 6293:2015 (equivalente ASTM D113). 25 °C, 5 cm/min. Mín 60 cm (DNIT 095/2006-EM).",
    },
    {
      name: "ductilidade_d2",
      banda: "Ductilidade",
      label: "Ductilidade corpo 2 (cm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
    },
    {
      name: "ductilidade_d3",
      banda: "Ductilidade",
      label: "Ductilidade corpo 3 (cm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
    },
    // === RTFOT (Rolling Thin-Film Oven Test) ===
    {
      name: "rtfot_pa_pre",
      banda: "Envelhecimento RTFOT",
      label: "RTFOT — PA antes do ensaio (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip: "RTFOT ABNT NBR 15235:2009 (equivalente ASTM D2872).",
    },
    {
      name: "rtfot_pa_pos",
      banda: "Envelhecimento RTFOT",
      label: "RTFOT — PA depois do ensaio (°C)",
      tipo: "number",
      required: true,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip: "RTFOT ABNT NBR 15235:2009 (equivalente ASTM D2872).",
    },
    {
      name: "rtfot_massa_pre",
      banda: "Envelhecimento RTFOT",
      label: "RTFOT — Recipiente 1 antes (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 3,
      tooltip:
        "Massa do recipiente 1 ANTES do envelhecimento RTFOT.",
    },
    {
      name: "rtfot_massa_pos",
      banda: "Envelhecimento RTFOT",
      label: "RTFOT — Recipiente 1 depois (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 3,
      tooltip:
        "Massa do recipiente 1 DEPOIS do envelhecimento RTFOT.",
    },
    {
      name: "rtfot_massa_pre2",
      banda: "Envelhecimento RTFOT",
      label: "RTFOT — Recipiente 2 antes (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 3,
      tooltip:
        "Massa do recipiente 2 ANTES do envelhecimento RTFOT.",
    },
    {
      name: "rtfot_massa_pos2",
      banda: "Envelhecimento RTFOT",
      label: "RTFOT — Recipiente 2 depois (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 3,
      tooltip:
        "Massa do recipiente 2 DEPOIS do envelhecimento RTFOT.",
    },
    // === Viscosidade Brookfield, fulgor e pós-RTFOT (T-187; DNIT 095/2006-EM Tab. 1) ===
    // Opcionais: sem o ensaio, o status sai null (nunca reprova a ficha).
    {
      name: "visc_135_cp",
      banda: "Viscosidade e ponto de fulgor",
      label: "Viscosidade Brookfield a 135 °C (cP)",
      tipo: "number",
      required: false,
      min: 0,
      max: 5000,
      decimals: 0,
      tooltip: "Brookfield SP21, 20 rpm — NBR 15184. Mín 274 cP (DNIT 095/2006-EM).",
    },
    {
      name: "visc_150_cp",
      banda: "Viscosidade e ponto de fulgor",
      label: "Viscosidade Brookfield a 150 °C (cP)",
      tipo: "number",
      required: false,
      min: 0,
      max: 5000,
      decimals: 0,
      tooltip: "Brookfield SP21, 20 rpm — NBR 15184. Mín 112 cP (DNIT 095/2006-EM).",
    },
    {
      name: "visc_177_cp",
      banda: "Viscosidade e ponto de fulgor",
      label: "Viscosidade Brookfield a 177 °C (cP)",
      tipo: "number",
      required: false,
      min: 0,
      max: 5000,
      decimals: 0,
      tooltip: "Brookfield SP21, 20 rpm — NBR 15184. Faixa 57–285 cP (DNIT 095/2006-EM).",
    },
    {
      name: "fulgor_c",
      banda: "Viscosidade e ponto de fulgor",
      label: "Ponto de fulgor (°C)",
      tipo: "number",
      required: false,
      min: 0,
      max: 400,
      decimals: 0,
      tooltip: "Vaso aberto de Cleveland — NBR 11341. Mín 235 °C (DNIT 095/2006-EM).",
    },
    {
      name: "pen_rtfot_r1",
      banda: "Penetração e ductilidade após o RTFOT",
      label: "Penetração pós-RTFOT réplica 1 (0,1 mm)",
      tipo: "number",
      required: false,
      min: 0,
      max: 500,
      decimals: 1,
      tooltip: "DNIT 155/2010-ME sobre o resíduo do RTFOT. Retida ≥ 55 % (Tab. 1 nota (3)).",
    },
    {
      name: "pen_rtfot_r2",
      banda: "Penetração e ductilidade após o RTFOT",
      label: "Penetração pós-RTFOT réplica 2 (0,1 mm)",
      tipo: "number",
      required: false,
      min: 0,
      max: 500,
      decimals: 1,
    },
    {
      name: "pen_rtfot_r3",
      banda: "Penetração e ductilidade após o RTFOT",
      label: "Penetração pós-RTFOT réplica 3 (0,1 mm)",
      tipo: "number",
      required: false,
      min: 0,
      max: 500,
      decimals: 1,
    },
    {
      name: "duct_rtfot_d1",
      banda: "Penetração e ductilidade após o RTFOT",
      label: "Ductilidade pós-RTFOT corpo 1 (cm)",
      tipo: "number",
      required: false,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip: "ABNT NBR 6293:2015 sobre o resíduo do RTFOT. Mín 20 cm (DNIT 095/2006-EM).",
    },
    {
      name: "duct_rtfot_d2",
      banda: "Penetração e ductilidade após o RTFOT",
      label: "Ductilidade pós-RTFOT corpo 2 (cm)",
      tipo: "number",
      required: false,
      min: 0,
      max: 200,
      decimals: 1,
    },
    {
      name: "duct_rtfot_d3",
      banda: "Penetração e ductilidade após o RTFOT",
      label: "Ductilidade pós-RTFOT corpo 3 (cm)",
      tipo: "number",
      required: false,
      min: 0,
      max: 200,
      decimals: 1,
    },
  ],
  formulas: [
    // #1 — Penetração média (3 réplicas)
    {
      id: "FE17_pen_media",
      output: "penetracao_media",
      decimals: 2,
      formula_tex: "\\frac{r_1 + r_2 + r_3}{3}",
      formula_expr: "(penetracao_r1 + penetracao_r2 + penetracao_r3) / 3",
      vars: [
        { campo: "penetracao_r1", descricao: "Réplica 1 (dmm)" },
        { campo: "penetracao_r2", descricao: "Réplica 2 (dmm)" },
        { campo: "penetracao_r3", descricao: "Réplica 3 (dmm)" },
      ],
      norma: "DNIT 155/2010-ME",
      nota:
        "Substitui DNER-ME 026/94 (norma anterior). " +
        "25 °C, 100 g, 5 s; média de ≥ 3 determinações, arredondada à " +
        "unidade. Amplitude máx−mín ≤ 4 décimos de mm para penetração " +
        "50–149 (Tab. 3), ver FE17_pen_desvio. Limite DNIT 095/2006-EM " +
        "Tab. 1: 50–70. Equivalente ABNT NBR 6576:2007.",
    },
    // #2 — Penetração: amplitude entre as determinações (DNIT 155/2010-ME Tab. 3)
    {
      id: "FE17_pen_desvio",
      output: "penetracao_desvio_abs",
      formula_tex: "\\max(r_i) - \\min(r_i)",
      formula_expr:
        "max(penetracao_r1, penetracao_r2, penetracao_r3) - min(penetracao_r1, penetracao_r2, penetracao_r3)",
      vars: [
        { campo: "penetracao_r1", descricao: "Réplica 1" },
        { campo: "penetracao_r2", descricao: "Réplica 2" },
        { campo: "penetracao_r3", descricao: "Réplica 3" },
      ],
      norma: "DNIT 155/2010-ME",
      nota:
        "Substitui DNER-ME 026/94 (norma anterior). " +
        "Amplitude entre as determinações (0,1 mm). Máx 4 para penetração " +
        "50–149 (DNIT 155/2010-ME Tab. 3); acima disso, repetir. " +
        "Corrigido em 2026-10 (T-182) — antes: max(abs(penetracao_r1 - " +
        "penetracao_media), abs(penetracao_r2 - penetracao_media), " +
        "abs(penetracao_r3 - penetracao_media)).",
    },
    // #3 — Ponto de amolecimento média (2 determinações)
    {
      id: "FE17_pa_media",
      output: "ponto_amolecimento_media",
      decimals: 2,
      formula_tex: "\\frac{pa_1 + pa_2}{2}",
      formula_expr: "(pa_r1 + pa_r2) / 2",
      vars: [
        { campo: "pa_r1", descricao: "Determinação 1 (°C)" },
        { campo: "pa_r2", descricao: "Determinação 2 (°C)" },
      ],
      norma: "DNIT 131/2010-ME",
      nota:
        "Substitui DNER-ME 042/94 (norma anterior). " +
        "Média das 2 esferas (aprox. 0,2 °C). Limite DNIT 095/2006-EM " +
        "Tab. 1: mín 46 °C. Equivalente ABNT NBR 6560:2016.",
    },
    // #4 — PA: diferença entre as 2 determinações (DNIT 131/2010-ME §5.4.1 k)
    {
      id: "FE17_pa_desvio",
      output: "ponto_amolecimento_desvio_abs",
      formula_tex: "|pa_1 - pa_2|",
      formula_expr: "abs(pa_r1 - pa_r2)",
      vars: [
        { campo: "pa_r1", descricao: "Determinação 1" },
        { campo: "pa_r2", descricao: "Determinação 2" },
      ],
      norma: "DNIT 131/2010-ME",
      nota:
        "Substitui DNER-ME 042/94 (norma anterior). " +
        "Diferença entre as 2 determinações; > 1 °C repete o ensaio " +
        "(DNIT 131/2010-ME §5.4.1 k). Corrigido em 2026-10 (T-182) — antes: " +
        "max(abs(pa_r1 - ponto_amolecimento_media), abs(pa_r2 - " +
        "ponto_amolecimento_media)).",
    },
    // #5 — RTFOT: PA pós-RTFOT − PA original médio (DNIT 095/2006-EM Tab. 1)
    {
      id: "FE17_rtfot_ajustado",
      output: "rtfot_amolecimento_ajustado",
      formula_tex: "\\Delta PA_{RTFOT} = PA_{pos} - \\overline{PA}",
      formula_expr: "rtfot_pa_pos - ponto_amolecimento_media",
      vars: [
        { campo: "rtfot_pa_pos", descricao: "PA depois RTFOT" },
        { campo: "ponto_amolecimento_media", descricao: "PA original médio (#3)" },
      ],
      norma: "DNIT 095/2006-EM",
      nota:
        "Aumento do PA após RTFOT (ABNT NBR 15235:2009) = PA pós − PA " +
        "original médio. Limite máx 8 °C (DNIT 095/2006-EM " +
        "Tab. 1). Equivalente " +
        "ASTM D2872.",
    },
    // #6 — RTFOT delta PA
    {
      id: "FE17_rtfot_delta_pa",
      output: "rtfot_delta_pa",
      formula_tex: "PA_{pos} - PA_{pre}",
      formula_expr: "rtfot_pa_pos - rtfot_pa_pre",
      vars: [
        { campo: "rtfot_pa_pre", descricao: "PA antes RTFOT" },
        { campo: "rtfot_pa_pos", descricao: "PA depois RTFOT" },
      ],
      norma: "DNIT 095/2006-EM",
      nota:
        "Substitui ASTM D2872 (norma anterior). " +
        "PA pós-RTFOT − PA pré-RTFOT. Limite máx 8 °C (DNIT 095/2006-EM " +
        "Tab. 1). Mesma grandeza de rtfot_amolecimento_ajustado quando o " +
        "PA pré é o PA original.",
    },
    // #7 — Ductilidade média (3 corpos de prova)
    {
      id: "FE17_ductilidade_media",
      output: "ductilidade_media",
      formula_tex: "\\frac{d_1 + d_2 + d_3}{3}",
      formula_expr: "(ductilidade_d1 + ductilidade_d2 + ductilidade_d3) / 3",
      vars: [
        { campo: "ductilidade_d1", descricao: "Corpo 1 (cm)" },
        { campo: "ductilidade_d2", descricao: "Corpo 2 (cm)" },
        { campo: "ductilidade_d3", descricao: "Corpo 3 (cm)" },
      ],
      norma: "ABNT NBR 6293:2015",
      nota:
        "Média de 3 CPs, 25 °C, 5 cm/min (conferir na íntegra da ABNT NBR " +
        "6293:2015). Limite DNIT 095/2006-EM Tab. 1: mín 60 cm (CAP " +
        "50/70); pós-RTFOT mín 20 cm. Equivalente ASTM D113.",
    },
    // #8 — RTFOT variação de massa (%) — média de 2 recipientes
    {
      id: "FE17_rtfot_perda_massa",
      output: "rtfot_perda_massa_pct",
      formula_tex:
        "\\frac{1}{2}\\left(\\frac{m_{1d}-m_{1a}}{m_{1a}} + " +
        "\\frac{m_{2d}-m_{2a}}{m_{2a}}\\right) \\times 100",
      formula_expr:
        "(((rtfot_massa_pos - rtfot_massa_pre) / rtfot_massa_pre * 100) + " +
        "((rtfot_massa_pos2 - rtfot_massa_pre2) / rtfot_massa_pre2 * 100)) / 2",
      vars: [
        { campo: "rtfot_massa_pre", descricao: "Recipiente 1 antes (g)" },
        { campo: "rtfot_massa_pos", descricao: "Recipiente 1 depois (g)" },
        { campo: "rtfot_massa_pre2", descricao: "Recipiente 2 antes (g)" },
        { campo: "rtfot_massa_pos2", descricao: "Recipiente 2 depois (g)" },
      ],
      norma: "ABNT NBR 15235:2009",
      nota:
        "Média dos 2 frascos, sinal da NBR 15235 " +
        "(perda negativa). Limite DNIT 095/2006-EM Tab. 1: máx 0,5 % em " +
        "módulo (a Obs. (2) da 095 define perda positiva). Equivalente " +
        "ASTM D2872.",
    },
    // #9 — Índice de susceptibilidade térmica (IST), DNIT 095/2006-EM Tab. 1 Obs. (1)
    // log = log10 (whitelist do _safe_eval); PEN em 0,1 mm, PA em °C.
    // Penetração 0 ou nula → log10 devolve null e o IST sai null.
    {
      id: "FE17_pen_index",
      output: "penetracao_index_PI",
      decimals: 2,
      formula_tex:
        "IST = \\frac{500\\log PEN + 20\\,PA - 1951}{120 - 50\\log PEN + PA}",
      formula_expr:
        "(500 * log10(penetracao_media) + 20 * ponto_amolecimento_media - 1951) / (120 - 50 * log10(penetracao_media) + ponto_amolecimento_media)",
      vars: [
        { campo: "penetracao_media", descricao: "Penetração média (#1)" },
        { campo: "ponto_amolecimento_media", descricao: "PA médio (#3)" },
      ],
      norma: "DNIT 095/2006-EM",
      nota:
        "Índice de susceptibilidade térmica (Pfeiffer & Van Doormaal, 1955, " +
        "penetração 800 no PA), DNIT 095/2006-EM Tab. 1 Obs. (1). Faixa " +
        "DNIT 095/2006-EM Tab. 1: −1,5 a +0,7. Corrigido em 2026-10 (T-182) — " +
        "antes: 0 (placeholder sem log10).",
    },
    // #10 a #18 — Brookfield, fulgor e pós-RTFOT (T-187; SPECS §Qualidade-Formulas-R3 §7).
    // Input vazio → comparação com null devolve null (status null, não 0).
    {
      id: "FE17_visc_135_status",
      output: "visc_135_status",
      formula_expr: "visc_135_cp >= lim_cap5070_visc_135_min_cp ? 1 : 0",
      vars: [
        { campo: "visc_135_cp", descricao: "Viscosidade Brookfield a 135 °C (cP)" },
        { campo: "lim_cap5070_visc_135_min_cp", descricao: "Mínimo da obra (limite_aceite; default 274 cP)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota:
        "Viscosidade Brookfield a 135 °C ≥ lim_cap5070_visc_135_min_cp (default 274 cP; NBR 15184, SP21, 20 rpm). " +
        "Sem o ensaio ou sem o limite, o status é null. Incluído em 2026-10 (T-187); limite configurável em T-227 S3d.2.",
    },
    {
      id: "FE17_visc_150_status",
      output: "visc_150_status",
      formula_expr: "visc_150_cp >= lim_cap5070_visc_150_min_cp ? 1 : 0",
      vars: [
        { campo: "visc_150_cp", descricao: "Viscosidade Brookfield a 150 °C (cP)" },
        { campo: "lim_cap5070_visc_150_min_cp", descricao: "Mínimo da obra (limite_aceite; default 112 cP)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota:
        "Viscosidade Brookfield a 150 °C ≥ lim_cap5070_visc_150_min_cp (default 112 cP; NBR 15184, SP21, 20 rpm). " +
        "Sem o ensaio ou sem o limite, o status é null. Incluído em 2026-10 (T-187); limite configurável em T-227 S3d.2.",
    },
    {
      id: "FE17_visc_177_status",
      output: "visc_177_status",
      formula_expr:
        "visc_177_cp >= lim_cap5070_visc_177_min_cp && visc_177_cp <= lim_cap5070_visc_177_max_cp ? 1 : 0",
      vars: [
        { campo: "visc_177_cp", descricao: "Viscosidade Brookfield a 177 °C (cP)" },
        { campo: "lim_cap5070_visc_177_min_cp", descricao: "Mínimo da obra (limite_aceite; default 57 cP)" },
        { campo: "lim_cap5070_visc_177_max_cp", descricao: "Máximo da obra (limite_aceite; default 285 cP)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota:
        "Viscosidade Brookfield a 177 °C entre lim_cap5070_visc_177_min_cp e _max_cp (default 57–285 cP; NBR 15184, SP21, " +
        "20 rpm). Sem o ensaio ou sem o limite, o status é null. Incluído em 2026-10 (T-187); limite configurável em T-227 S3d.2.",
    },
    {
      id: "FE17_fulgor_status",
      output: "fulgor_status",
      formula_expr: "fulgor_c >= lim_cap5070_fulgor_min_c ? 1 : 0",
      vars: [
        { campo: "fulgor_c", descricao: "Ponto de fulgor (°C)" },
        { campo: "lim_cap5070_fulgor_min_c", descricao: "Mínimo da obra (limite_aceite; default 235 °C)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota:
        "Ponto de fulgor ≥ lim_cap5070_fulgor_min_c (default 235 °C; vaso aberto de Cleveland, NBR 11341). Sem " +
        "o ensaio ou sem o limite, o status é null. Incluído em 2026-10 (T-187); limite configurável em T-227 S3d.2.",
    },
    {
      id: "FE17_pen_rtfot_media",
      output: "pen_rtfot_media",
      formula_tex: "\\overline{PEN}_{RTFOT}",
      formula_expr: "avg(pen_rtfot_r1, pen_rtfot_r2, pen_rtfot_r3)",
      vars: [
        { campo: "pen_rtfot_r1", descricao: "Réplica 1 pós-RTFOT (0,1 mm)" },
        { campo: "pen_rtfot_r2", descricao: "Réplica 2 pós-RTFOT (0,1 mm)" },
        { campo: "pen_rtfot_r3", descricao: "Réplica 3 pós-RTFOT (0,1 mm)" },
      ],
      norma: "DNIT 155/2010-ME",
      nota:
        "Média da penetração do resíduo do RTFOT (ABNT NBR 15235:2009); " +
        "avg ignora réplicas vazias. Incluído em 2026-10 (T-187).",
    },
    {
      id: "FE17_pen_retida_pct",
      output: "pen_retida_pct",
      formula_tex: "\\frac{PEN_{RTFOT}}{PEN_{orig}} \\times 100",
      formula_expr: "pen_rtfot_media / penetracao_media * 100",
      vars: [
        { campo: "pen_rtfot_media", descricao: "Penetração média pós-RTFOT (#14)" },
        { campo: "penetracao_media", descricao: "Penetração média original (#1)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 nota (3)",
      nota:
        "Penetração retida = penetração pós-RTFOT / penetração original × " +
        "100. Incluído em 2026-10 (T-187).",
    },
    {
      id: "FE17_pen_retida_status",
      output: "pen_retida_status",
      formula_expr: "pen_retida_pct >= lim_cap5070_pen_retida_min_pct ? 1 : 0",
      vars: [
        { campo: "pen_retida_pct", descricao: "Penetração retida (%)" },
        { campo: "lim_cap5070_pen_retida_min_pct", descricao: "Mínimo da obra (limite_aceite; default 55 %)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota:
        "Penetração retida ≥ lim_cap5070_pen_retida_min_pct (default 55 %; Tab. 1 nota (3)). Sem a penetração " +
        "pós-RTFOT ou sem o limite, o status é null. Incluído em 2026-10 (T-187); limite configurável em T-227 S3d.2.",
    },
    {
      id: "FE17_duct_rtfot_media",
      output: "duct_rtfot_media",
      formula_tex: "\\overline{d}_{RTFOT}",
      formula_expr: "avg(duct_rtfot_d1, duct_rtfot_d2, duct_rtfot_d3)",
      vars: [
        { campo: "duct_rtfot_d1", descricao: "Corpo 1 pós-RTFOT (cm)" },
        { campo: "duct_rtfot_d2", descricao: "Corpo 2 pós-RTFOT (cm)" },
        { campo: "duct_rtfot_d3", descricao: "Corpo 3 pós-RTFOT (cm)" },
      ],
      norma: "ABNT NBR 6293:2015",
      nota:
        "Média da ductilidade do resíduo do RTFOT; avg ignora corpos de " +
        "prova vazios. Incluído em 2026-10 (T-187).",
    },
    {
      id: "FE17_duct_rtfot_status",
      output: "duct_rtfot_status",
      formula_expr: "duct_rtfot_media >= lim_cap5070_duct_rtfot_min_cm ? 1 : 0",
      vars: [
        { campo: "duct_rtfot_media", descricao: "Ductilidade média pós-RTFOT (cm)" },
        { campo: "lim_cap5070_duct_rtfot_min_cm", descricao: "Mínimo da obra (limite_aceite; default 20 cm)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota:
        "Ductilidade pós-RTFOT ≥ lim_cap5070_duct_rtfot_min_cm (default 20 cm). Sem o ensaio ou sem o limite, o status é null. " +
        "Incluído em 2026-10 (T-187); limite configurável em T-227 S3d.2.",
    },
    // T-227 S3d.2 — status dos limites que só estavam em nota (DECISÃO-59). 1 = conforme; sem dado ou sem limite = null.
    {
      id: "FE17_pen_status",
      output: "pen_status",
      formula_expr:
        "penetracao_media >= lim_cap5070_pen_min_dmm && penetracao_media <= lim_cap5070_pen_max_dmm ? 1 : 0",
      vars: [
        { campo: "penetracao_media", descricao: "Penetração média (#1)" },
        { campo: "lim_cap5070_pen_min_dmm", descricao: "Mínimo da obra (default 50 dmm)" },
        { campo: "lim_cap5070_pen_max_dmm", descricao: "Máximo da obra (default 70 dmm)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota: "Penetração média entre lim_cap5070_pen_min_dmm e _max_dmm (default 50–70 dmm).",
    },
    {
      id: "FE17_pa_status",
      output: "pa_status",
      formula_expr:
        "ponto_amolecimento_media >= lim_cap5070_pa_min_c && ponto_amolecimento_media <= lim_cap5070_pa_max_c ? 1 : 0",
      vars: [
        { campo: "ponto_amolecimento_media", descricao: "PA médio (#3)" },
        { campo: "lim_cap5070_pa_min_c", descricao: "Mínimo da obra (default 46 °C)" },
        { campo: "lim_cap5070_pa_max_c", descricao: "Teto da obra (default 1000 °C = sem teto)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota:
        "Ponto de amolecimento médio ≥ lim_cap5070_pa_min_c (default 46 °C, DNIT 095). " +
        "A norma não fixa teto: o default de lim_cap5070_pa_max_c é 1000 °C (sem teto, DECISÃO-63); só há teto se o cliente configurar.",
    },
    {
      id: "FE17_duct_status",
      output: "duct_status",
      formula_expr: "ductilidade_media >= lim_cap5070_duct_min_cm ? 1 : 0",
      vars: [
        { campo: "ductilidade_media", descricao: "Ductilidade média (#7)" },
        { campo: "lim_cap5070_duct_min_cm", descricao: "Mínimo da obra (default 60 cm)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota: "Ductilidade média a 25 °C ≥ lim_cap5070_duct_min_cm (default 60 cm).",
    },
    {
      id: "FE17_ist_status",
      output: "ist_status",
      formula_expr:
        "penetracao_index_PI >= lim_cap5070_ist_min && penetracao_index_PI <= lim_cap5070_ist_max ? 1 : 0",
      vars: [
        { campo: "penetracao_index_PI", descricao: "IST (#9)" },
        { campo: "lim_cap5070_ist_min", descricao: "Mínimo da obra (default -1,5)" },
        { campo: "lim_cap5070_ist_max", descricao: "Máximo da obra (default 0,7)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 Obs. (1)",
      nota: "IST entre lim_cap5070_ist_min e _max (default −1,5 a +0,7).",
    },
    {
      id: "FE17_perda_massa_status",
      output: "perda_massa_status",
      formula_expr: "abs(rtfot_perda_massa_pct) <= lim_cap5070_perda_massa_max_pct ? 1 : 0",
      vars: [
        { campo: "rtfot_perda_massa_pct", descricao: "Variação de massa pós-RTFOT (#8)" },
        { campo: "lim_cap5070_perda_massa_max_pct", descricao: "Máximo da obra (default 0,5 %)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota: "Variação de massa pós-RTFOT em módulo ≤ lim_cap5070_perda_massa_max_pct (default 0,5 %).",
    },
    {
      id: "FE17_delta_pa_rtfot_status",
      output: "delta_pa_rtfot_status",
      formula_expr: "abs(rtfot_amolecimento_ajustado) <= lim_cap5070_delta_pa_rtfot_max_c ? 1 : 0",
      vars: [
        { campo: "rtfot_amolecimento_ajustado", descricao: "Variação do PA pós-RTFOT (#5)" },
        { campo: "lim_cap5070_delta_pa_rtfot_max_c", descricao: "Máximo da obra (default 8 °C)" },
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota: "Variação do PA pós-RTFOT em módulo ≤ lim_cap5070_delta_pa_rtfot_max_c (default 8 °C; DECISÃO-61).",
    },
    {
      id: "FE17_avaliados",
      output: "fe17_avaliados",
      formula_expr: "sum(" + FE17_STATUS.map((s) => `${s} * 0 + 1`).join(", ") + ")",
      vars: FE17_STATUS.map((s) => ({ campo: s, descricao: "Status parcial" })),
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota: `Quantos dos ${FE17_STATUS.length} status têm resultado (ensaio lançado e limite presente). DECISÃO-62.`,
    },
    {
      id: "FE17_status_geral",
      output: "fe17_status",
      formula_expr: `fe17_avaliados > 0 ? min(${FE17_STATUS.join(", ")}) : 0 / 0`,
      vars: [
        { campo: "fe17_avaliados", descricao: "Quantidade de status avaliados" },
        ...FE17_STATUS.map((s) => ({ campo: s, descricao: "Status parcial" })),
      ],
      norma: "DNIT 095/2006-EM Tab. 1 (CAP 50/70)",
      nota:
        "Só os ensaios lançados contam (DECISÃO-62): 0 se algum status disponível for reprovado; " +
        "1 se todos os disponíveis forem conformes; vazio se nenhum foi ensaiado.",
    },
  ],
  // --------------------------------------------------------------------------
  // outputs_principais (T-40.B Phase 2c — 2026-08-05)
  // --------------------------------------------------------------------------
  // Indicadores exibidos no topo da GradeSidebar —Quick glance dos resultados
  // de caracterização reológica. Demais outputs (desvios, RTFOT) permanecem
  // visíveis na grade.
  // --------------------------------------------------------------------------
  outputs_principais: [
    "penetracao_media", // Penetração média (dmm) — âncora de especificação.
    "ponto_amolecimento_media", // PA médio (°C) — segunda âncora de classe.
    "penetracao_index_PI", // PI — indicador reológico derivado.
    "pen_retida_status", // Penetração retida pós-RTFOT (T-187).
    "duct_rtfot_status", // Ductilidade pós-RTFOT (T-187).
    "fulgor_status", // Ponto de fulgor (T-187).
    "pen_status", // Penetração na faixa (T-227 S3d.2).
    "pa_status", // PA na faixa (T-227 S3d.2).
    "fe17_status", // Status geral da ficha (T-227 S3d.2).
    "fe17_avaliados", // Quantos status entraram no geral (DECISÃO-62).
  ],
};

/**
 * T-251: variante CAP 30/45 (DNIT 095/2006-EM Tab. 1, coluna 30/45). Reusa as fórmulas da ficha e só troca
 * os limites lidos (`lim_cap5070_*` → `lim_cap3045_*`, defaults em `limite_aceite` tipo `cap_30_45`).
 * Textos com "default <número>" viram "default do CAP 30/45" para não mostrar o valor do 50/70.
 */
const trocarTexto = (t: string): string =>
  t
    .replaceAll("lim_cap5070_", "lim_cap3045_")
    .replaceAll("CAP 50/70", "CAP 30/45")
    .replace(/default [−\-\d][^;)]*/g, "default do CAP 30/45");

const FORMULAS_CAP_30_45 = FE17_BASE.formulas
  .filter((f) => JSON.stringify(f).includes("lim_cap5070_"))
  .map((f) => ({
    ...f,
    formula_expr: trocarTexto(f.formula_expr),
    vars: f.vars.map((v) => ({ ...v, campo: trocarTexto(v.campo), descricao: trocarTexto(v.descricao) })),
    norma: f.norma === undefined ? undefined : trocarTexto(f.norma),
    nota: f.nota === undefined ? undefined : trocarTexto(f.nota),
  }));

export const FE17_CAP_50_70: FichaSpec = comFaixas({
  ...FE17_BASE,
  variantes: [{ code: "cap_30_45", label: "CAP 30/45", overrides: { formulas: FORMULAS_CAP_30_45 } }],
});
