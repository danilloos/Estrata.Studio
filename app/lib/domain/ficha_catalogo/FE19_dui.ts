/**
 * FE19 — Danos por Umidade Induzida (DUI / DNIT 180/2018-ME, R9).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §3 (R9) e §12.
 *
 * Avalia a perda de resistência à tração de misturas asfálticas por
 * umidade induzida. Compara a resistência à tração por compressão
 * diametral de corpos de prova secos e condicionados (vácuo,
 * congelamento, banho a 60 °C por 24 h). Indicador R9 compulsório em
 * obras de pavimentação asfáltica (susceptibilidade à umidade).
 *
 * Faz parte do Wave 1 (7 FEs críticos). Família `misturas_asfalticas`,
 * etapa `dosagem_marshall` (controle de mistura).
 *
 * Normas: DNIT 180/2018-ME (equivalente AASHTO T283); saturação 55–80 %
 * (§6.5 f); 51 fórmulas; limite RRT: DNIT 031/2024-ES Tab. 4.
 *
 * **Protocolo (resumo, DNIT 180/2018-ME):**
 *   1. Moldar 6 corpos de prova com vazios 7 % ± 1 % (§5 b).
 *   2. Grupo seco (cp 1-3): tração por compressão diametral a 25 °C
 *      (DNIT 136/2018-ME).
 *   3. Grupo condicionado (cp 4-6): saturação sob vácuo 55–80 % (§6.5 f),
 *      congelamento −18 °C por no mínimo 16 h, banho 60 °C por 24 h;
 *      depois tração a 25 °C.
 *   4. RRT = (RT condicionada média / RT seca média) × 100 (§7).
 *
 * **51 fórmulas** (T-187; SPECS §Qualidade-Formulas-R3 §5):
 *
 *   - Resumo do grupo seco (13 originais, −2): volume médio, densidade
 *     bruta média, absorção, RT média seca/condicionada (agora lendo a RT por
 *     CP), `dui_pct` (RRT), perda, desvio máximo seco, `dui_status`,
 *     `vol_vv_pct` e `vol_status_vv`.
 *   - Por CP seco (×3): `gmb_seco_i`, `var_seco_i_pct`, `var_seco_i_status`
 *     (180 §5 b, §6.1: cada um dos seis CP em 6–8 %).
 *   - Por CP condicionado (×3): `vol_cond_i_cm3`, `gmb_cond_i`,
 *     `var_cond_i_pct`/`_status`, `grau_saturacao_cond_i_pct`/`_status`
 *     (S exato, 180 §6.4 Eq. 2 e §6.5 e)–f); janela 55–80 %).
 *   - RT por CP (×6): `rt_seca_i_mpa`, `rt_cond_i_mpa` (carga opcional, 136
 *     Eq. 1; sem carga usa a RT digitada) e `rt_*_i_desvio_pct` (±10 %,
 *     136 §6) + `rt_desvio_status`.
 *   - Removidos: `grau_saturacao_pct` e `grau_saturacao_status`
 *     (aproximação do grupo seco).
 *
 * **Nota técnica:** os campos `estabilidade_*` recebem a resistência à
 * tração por compressão diametral (MPa, DNIT 136/2018-ME Eq. 1), não a
 * estabilidade Marshall. A RRT é razão adimensional. Hipóteses
 * documentadas em cada `nota`.
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";
import { ATRIBUTOS_GMM } from "./_gmm";

// ----------------------------------------------------------------------------
// Catálogo FE19 — const única exportada
// ----------------------------------------------------------------------------

export const FE19_DUI: FichaSpec = comFaixas({
  fe_code: "FE19",
  familia: "misturas_asfalticas",
  titulo: "Danos por Umidade Induzida (DUI)",
  norma_principal: "DNIT 180/2018-ME",
  descricao_brief:
    "Avalia a perda de resistência por umidade induzida (DNIT 180/2018-ME): " +
    "compara a resistência à tração por compressão diametral de corpos " +
    "secos e condicionados (vácuo, congelamento, banho a 60 °C por 24 h). " +
    "Resultado principal: RRT (%), indicador contratual compulsório (R9). " +
    "Equivalente AASHTO T283.",
  regras_r: ["R9"],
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
        { value: "CBUQ", label: "CBUQ" },
        { value: "PMQ", label: "PMQ" },
        { value: "MICRO", label: "Microrrevestimento" },
        { value: "OUTRO", label: "Outra" },
      ],
    },
    {
      name: "temperatura_condicionamento",
      label: "Temperatura de condicionamento (°C)",
      tipo: "number",
      required: true,
      default: 60,
      min: 0,
      max: 100,
      decimals: 1,
      tooltip:
        "Temperatura do banho de condicionamento do grupo condicionado: " +
        "60 ºC ± 1 ºC (DNIT 180/2018-ME §6.5 g)). Equivalente AASHTO T283.",
    },
    {
      name: "periodo_condicionamento_h",
      label: "Período de condicionamento (h)",
      tipo: "number",
      required: true,
      default: 24,
      min: 0,
      max: 72,
      decimals: 0,
      tooltip:
        "Permanência no banho a 60 ºC: 24 h ± 1 h (DNIT 180/2018-ME §6.5 g)).",
    },
    {
      name: "temperatura_ensaio_tracao",
      label: "Temperatura de ensaio de tração (°C)",
      tipo: "number",
      required: true,
      default: 25,
      min: 0,
      max: 60,
      decimals: 1,
      tooltip:
        "Temperatura do ensaio de tração por compressão diametral: " +
        "25,0 ºC ± 0,5 ºC (DNIT 180/2018-ME §4 e); DNIT 136/2018-ME §3 d)). " +
        "Antes da ruptura, banho a 25 ºC ± 1 ºC por 2 h a 3 h (180 §6.5 h)).",
    },
    {
      name: "congelamento_temp_c",
      label: "Temperatura de congelamento (°C)",
      tipo: "number",
      unidade: "°C",
      required: true,
      min: -40,
      max: 0,
      decimals: 1,
      default: -18,
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Congelamento fora de −18 ºC ± 3 ºC (DNIT 180/2018-ME §6.5 g)).",
          regra: ({ value }) =>
            typeof value !== "number" || (value >= -21 && value <= -15),
        },
      ],
      tooltip:
        "Congelamento do grupo condicionado a −18 ºC ± 3 ºC (DNIT 180/2018-ME §6.5 g)).",
    },
    {
      name: "congelamento_h",
      label: "Tempo de congelamento (h)",
      tipo: "number",
      unidade: "h",
      required: true,
      min: 0,
      max: 72,
      decimals: 1,
      default: 16,
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Congelamento abaixo do mínimo de 16 h (DNIT 180/2018-ME §6.5 g)).",
          regra: ({ value }) =>
            typeof value !== "number" || (value >= 16),
        },
      ],
      tooltip:
        "Permanência no congelador: mínimo de 16 h (DNIT 180/2018-ME §6.5 g)).",
    },
    {
      name: "banho_60_h",
      label: "Tempo de banho a 60 °C (h)",
      tipo: "number",
      unidade: "h",
      required: true,
      min: 0,
      max: 72,
      decimals: 1,
      default: 24,
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Banho a 60 ºC fora de 24 h ± 1 h (DNIT 180/2018-ME §6.5 g)).",
          regra: ({ value }) =>
            typeof value !== "number" || (value >= 23 && value <= 25),
        },
      ],
      tooltip:
        "Banho a 60 ºC por 24 h ± 1 h (DNIT 180/2018-ME §6.5 g)).",
    },
    {
      name: "banho_25_h",
      label: "Tempo de banho a 25 °C (h)",
      tipo: "number",
      unidade: "h",
      required: true,
      min: 0,
      max: 24,
      decimals: 1,
      default: 2,
      validations: [
        {
          tipo: "range",
          severidade: "alerta",
          mensagem: "Banho a 25 ºC fora de 2 h a 3 h (DNIT 180/2018-ME §6.5 h)).",
          regra: ({ value }) =>
            typeof value !== "number" || (value >= 2 && value <= 3),
        },
      ],
      tooltip:
        "Banho a 25 ºC por 2 h a 3 h antes da ruptura (DNIT 180/2018-ME §6.5 h)).",
    },
    ...ATRIBUTOS_GMM,
  ],
  resultado_bruto: [
    {
      name: "diametro_cp",
      label: "Diâmetro dos corpos de prova (mm)",
      tipo: "number",
      required: true,
      default: 101.6,
      // 100 mm ± 2 mm (DNIT 180/2018-ME §4 a)). Corrigido em 2026-10
      // (T-182) — antes: min 50, max 150.
      min: 98,
      max: 102,
      decimals: 1,
      tooltip:
        "Diâmetro do CP: 100 mm ± 2 mm (DNIT 180/2018-ME §4 a)); média de 4 " +
        "medidas, duas ortogonais em cada face (§6.3 b)). Marshall de " +
        "101,6 mm está dentro da tolerância.",
    },
    {
      name: "massa_seca_cp_1",
      label: "Massa seca cp 1 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip: "Massa do corpo 1 seco em estufa (grupo seco).",
    },
    {
      name: "massa_seca_cp_2",
      label: "Massa seca cp 2 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip: "Massa do corpo 2 seco em estufa (grupo seco).",
    },
    {
      name: "massa_seca_cp_3",
      label: "Massa seca cp 3 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip: "Massa do corpo 3 seco em estufa (grupo seco).",
    },
    {
      name: "massa_imersa_cp_1",
      label: "Massa imersa cp 1 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa do cp 1 IMERSO em água — " +
        "usada no volume por deslocamento e na absorção volumétrica.",
    },
    {
      name: "massa_imersa_cp_2",
      label: "Massa imersa cp 2 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa do cp 2 IMERSO em água — " +
        "usada no volume por deslocamento e na absorção volumétrica.",
    },
    {
      name: "massa_imersa_cp_3",
      label: "Massa imersa cp 3 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa do cp 3 IMERSO em água — " +
        "usada no volume por deslocamento e na absorção volumétrica.",
    },
    {
      name: "massa_ssd_cp_1",
      label: "Massa SSD cp 1 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa saturada superfície seca do cp 1 — usada no volume por deslocamento " +
        "(SSD−imersa) e na absorção volumétrica.",
    },
    {
      name: "massa_ssd_cp_2",
      label: "Massa SSD cp 2 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa saturada superfície seca do cp 2 — usada no volume por deslocamento " +
        "(SSD−imersa) e na absorção volumétrica.",
    },
    {
      name: "massa_ssd_cp_3",
      label: "Massa SSD cp 3 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa saturada superfície seca do cp 3 — usada no volume por deslocamento " +
        "(SSD−imersa) e na absorção volumétrica.",
    },
    {
      name: "altura_cp_1",
      label: "Altura cp 1 (mm)",
      tipo: "number",
      required: true,
      // 50 a 70 mm (DNIT 180/2018-ME §4 a)). Corrigido em 2026-10 (T-182)
      // — antes: min 0, max 150.
      min: 50,
      max: 70,
      decimals: 1,
      tooltip:
        "Altura do CP: 50 mm a 70 mm (DNIT 180/2018-ME §4 a)); média de 4 " +
        "medidas a 90º (§6.3 a)). Marshall padrão ≈ 63,5 mm.",
    },
    {
      name: "altura_cp_2",
      label: "Altura cp 2 (mm)",
      tipo: "number",
      required: true,
      // 50 a 70 mm (DNIT 180/2018-ME §4 a)). Corrigido em 2026-10 (T-182)
      // — antes: min 0, max 150.
      min: 50,
      max: 70,
      decimals: 1,
      tooltip:
        "Altura do CP: 50 mm a 70 mm (DNIT 180/2018-ME §4 a)); média de 4 " +
        "medidas a 90º (§6.3 a)). Marshall padrão ≈ 63,5 mm.",
    },
    {
      name: "altura_cp_3",
      label: "Altura cp 3 (mm)",
      tipo: "number",
      required: true,
      // 50 a 70 mm (DNIT 180/2018-ME §4 a)). Corrigido em 2026-10 (T-182)
      // — antes: min 0, max 150.
      min: 50,
      max: 70,
      decimals: 1,
      tooltip:
        "Altura do CP: 50 mm a 70 mm (DNIT 180/2018-ME §4 a)); média de 4 " +
        "medidas a 90º (§6.3 a)). Marshall padrão ≈ 63,5 mm.",
    },
    {
      name: "estabilidade_seca_1",
      label: "Resistência à tração (RT) seca cp 1 (MPa)",
      tipo: "number",
      unidade: "MPa",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Resistência à tração por compressão diametral do cp 1 do grupo " +
        "seco, a 25 °C: RT = 2F/(π·H·D), F em N, D e H em mm (DNIT " +
        "136/2018-ME §6, Eq. 1; DNIT 180/2018-ME §7). Não usar estabilidade " +
        "Marshall.",
    },
    {
      name: "estabilidade_seca_2",
      label: "Resistência à tração (RT) seca cp 2 (MPa)",
      tipo: "number",
      unidade: "MPa",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Resistência à tração por compressão diametral do cp 2 do grupo " +
        "seco, a 25 °C: RT = 2F/(π·H·D), F em N, D e H em mm (DNIT " +
        "136/2018-ME §6, Eq. 1; DNIT 180/2018-ME §7). Não usar estabilidade " +
        "Marshall.",
    },
    {
      name: "estabilidade_seca_3",
      label: "Resistência à tração (RT) seca cp 3 (MPa)",
      tipo: "number",
      unidade: "MPa",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Resistência à tração por compressão diametral do cp 3 do grupo " +
        "seco, a 25 °C: RT = 2F/(π·H·D), F em N, D e H em mm (DNIT " +
        "136/2018-ME §6, Eq. 1; DNIT 180/2018-ME §7). Não usar estabilidade " +
        "Marshall.",
    },
    {
      name: "gmm_referencia",
      label: "Gmm de referência do projeto",
      tipo: "number",
      required: false,
      min: 1.5,
      max: 3.0,
      decimals: 3,
      tooltip:
        "Gmm (ABNT NBR 15619:2016; DNIT 180/2018-ME §6.1). Habilita Vv " +
        "(7 % ± 1 %, §5 b)) e grau de saturação (55 % a 80 %, §6.5 f)). " +
        "Opcional.",
    },
    {
      name: "estabilidade_condicionada_1",      label: "Resistência à tração (RT) condicionada cp 1 (MPa)",
      tipo: "number",
      unidade: "MPa",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Resistência à tração por compressão diametral do cp 1 do grupo " +
        "condicionado, a 25 °C: RT = 2F/(π·H·D), F em N, D e H em mm (DNIT " +
        "136/2018-ME §6, Eq. 1; DNIT 180/2018-ME §7). Não usar estabilidade " +
        "Marshall.",
    },
    {
      name: "estabilidade_condicionada_2",
      label: "Resistência à tração (RT) condicionada cp 2 (MPa)",
      tipo: "number",
      unidade: "MPa",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Resistência à tração por compressão diametral do cp 2 do grupo " +
        "condicionado, a 25 °C: RT = 2F/(π·H·D), F em N, D e H em mm (DNIT " +
        "136/2018-ME §6, Eq. 1; DNIT 180/2018-ME §7). Não usar estabilidade " +
        "Marshall.",
    },
    {
      name: "estabilidade_condicionada_3",
      label: "Resistência à tração (RT) condicionada cp 3 (MPa)",
      tipo: "number",
      unidade: "MPa",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Resistência à tração por compressão diametral do cp 3 do grupo " +
        "condicionado, a 25 °C: RT = 2F/(π·H·D), F em N, D e H em mm (DNIT " +
        "136/2018-ME §6, Eq. 1; DNIT 180/2018-ME §7). Não usar estabilidade " +
        "Marshall.",
    },
    {
      name: "massa_seca_cond_1",
      label: "Massa seca cp 1 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa A do cp 1 condicionado, seco ao ar (DNIT 180/2018-ME §6.5 e)); base do Gmb e do volume de vazios.",
    },
    {
      name: "massa_imersa_cond_1",
      label: "Massa imersa cp 1 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa B do cp 1 condicionado, imerso em água (DNIT 180/2018-ME §6.4); volume E = C − B.",
    },
    {
      name: "massa_ssd_cond_1",
      label: "Massa SSD cp 1 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa C do cp 1 condicionado, saturado superfície seca, antes do vácuo (DNIT 180/2018-ME §6.4).",
    },
    {
      name: "massa_vacuo_cond_1",
      label: "Massa após vácuo cp 1 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa B' do cp 1 após saturação sob vácuo e superfície seca (DNIT 180/2018-ME §6.5 d)); dá o grau de saturação S.",
    },
    {
      name: "altura_cond_1",
      label: "Altura cp 1 cond. (mm)",
      tipo: "number",
      unidade: "mm",
      required: true,
      min: 50,
      max: 70,
      decimals: 1,
      tooltip:
        "Altura do cp 1 condicionado: 50 mm a 70 mm (DNIT 180/2018-ME §4 a)); usada na RT pela carga (DNIT 136/2018-ME Eq. 1).",
    },
    {
      name: "massa_seca_cond_2",
      label: "Massa seca cp 2 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa A do cp 2 condicionado, seco ao ar (DNIT 180/2018-ME §6.5 e)); base do Gmb e do volume de vazios.",
    },
    {
      name: "massa_imersa_cond_2",
      label: "Massa imersa cp 2 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa B do cp 2 condicionado, imerso em água (DNIT 180/2018-ME §6.4); volume E = C − B.",
    },
    {
      name: "massa_ssd_cond_2",
      label: "Massa SSD cp 2 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa C do cp 2 condicionado, saturado superfície seca, antes do vácuo (DNIT 180/2018-ME §6.4).",
    },
    {
      name: "massa_vacuo_cond_2",
      label: "Massa após vácuo cp 2 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa B' do cp 2 após saturação sob vácuo e superfície seca (DNIT 180/2018-ME §6.5 d)); dá o grau de saturação S.",
    },
    {
      name: "altura_cond_2",
      label: "Altura cp 2 cond. (mm)",
      tipo: "number",
      unidade: "mm",
      required: true,
      min: 50,
      max: 70,
      decimals: 1,
      tooltip:
        "Altura do cp 2 condicionado: 50 mm a 70 mm (DNIT 180/2018-ME §4 a)); usada na RT pela carga (DNIT 136/2018-ME Eq. 1).",
    },
    {
      name: "massa_seca_cond_3",
      label: "Massa seca cp 3 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa A do cp 3 condicionado, seco ao ar (DNIT 180/2018-ME §6.5 e)); base do Gmb e do volume de vazios.",
    },
    {
      name: "massa_imersa_cond_3",
      label: "Massa imersa cp 3 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa B do cp 3 condicionado, imerso em água (DNIT 180/2018-ME §6.4); volume E = C − B.",
    },
    {
      name: "massa_ssd_cond_3",
      label: "Massa SSD cp 3 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa C do cp 3 condicionado, saturado superfície seca, antes do vácuo (DNIT 180/2018-ME §6.4).",
    },
    {
      name: "massa_vacuo_cond_3",
      label: "Massa após vácuo cp 3 cond. (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 5000,
      decimals: 1,
      tooltip:
        "Massa B' do cp 3 após saturação sob vácuo e superfície seca (DNIT 180/2018-ME §6.5 d)); dá o grau de saturação S.",
    },
    {
      name: "altura_cond_3",
      label: "Altura cp 3 cond. (mm)",
      tipo: "number",
      unidade: "mm",
      required: true,
      min: 50,
      max: 70,
      decimals: 1,
      tooltip:
        "Altura do cp 3 condicionado: 50 mm a 70 mm (DNIT 180/2018-ME §4 a)); usada na RT pela carga (DNIT 136/2018-ME Eq. 1).",
    },
    {
      name: "carga_seca_1_n",
      label: "Carga de ruptura seca cp 1 (N)",
      tipo: "number",
      unidade: "N",
      required: false,
      min: 0,
      max: 100000,
      decimals: 0,
      tooltip:
        "Opcional: carga F do cp 1 seco; com ela a RT sai de 2F/(π·D·H) (DNIT 136/2018-ME Eq. 1). Vazio usa a RT digitada.",
    },
    {
      name: "carga_cond_1_n",
      label: "Carga de ruptura cond. cp 1 (N)",
      tipo: "number",
      unidade: "N",
      required: false,
      min: 0,
      max: 100000,
      decimals: 0,
      tooltip:
        "Opcional: carga F do cp 1 condicionado; com ela a RT sai de 2F/(π·D·H) (DNIT 136/2018-ME Eq. 1). Vazio usa a RT digitada.",
    },
    {
      name: "carga_seca_2_n",
      label: "Carga de ruptura seca cp 2 (N)",
      tipo: "number",
      unidade: "N",
      required: false,
      min: 0,
      max: 100000,
      decimals: 0,
      tooltip:
        "Opcional: carga F do cp 2 seco; com ela a RT sai de 2F/(π·D·H) (DNIT 136/2018-ME Eq. 1). Vazio usa a RT digitada.",
    },
    {
      name: "carga_cond_2_n",
      label: "Carga de ruptura cond. cp 2 (N)",
      tipo: "number",
      unidade: "N",
      required: false,
      min: 0,
      max: 100000,
      decimals: 0,
      tooltip:
        "Opcional: carga F do cp 2 condicionado; com ela a RT sai de 2F/(π·D·H) (DNIT 136/2018-ME Eq. 1). Vazio usa a RT digitada.",
    },
    {
      name: "carga_seca_3_n",
      label: "Carga de ruptura seca cp 3 (N)",
      tipo: "number",
      unidade: "N",
      required: false,
      min: 0,
      max: 100000,
      decimals: 0,
      tooltip:
        "Opcional: carga F do cp 3 seco; com ela a RT sai de 2F/(π·D·H) (DNIT 136/2018-ME Eq. 1). Vazio usa a RT digitada.",
    },
    {
      name: "carga_cond_3_n",
      label: "Carga de ruptura cond. cp 3 (N)",
      tipo: "number",
      unidade: "N",
      required: false,
      min: 0,
      max: 100000,
      decimals: 0,
      tooltip:
        "Opcional: carga F do cp 3 condicionado; com ela a RT sai de 2F/(π·D·H) (DNIT 136/2018-ME Eq. 1). Vazio usa a RT digitada.",
    },
  ],
  formulas: [
    // #1 — Volume médio dos corpos de prova por deslocamento (cm³)
    //
    // V_i = m_SSD,i − m_imersa,i (regra do laboratório)
    {
      id: "FE19_volume_medio_cp",
      output: "volume_medio_cp_cm3",
      formula_tex:
        "V_{med} = \\frac{1}{3} \\sum_{i=1}^{3} (m_{SSD,i} - m_{imersa,i})",
      formula_expr:
        "((massa_ssd_cp_1 - massa_imersa_cp_1) + " +
        "(massa_ssd_cp_2 - massa_imersa_cp_2) + " +
        "(massa_ssd_cp_3 - massa_imersa_cp_3)) / 3",
      vars: [
        { campo: "massa_ssd_cp_1", descricao: "Massa SSD cp 1 (g)" },
        { campo: "massa_imersa_cp_1", descricao: "Massa imersa cp 1 (g)" },
        { campo: "massa_ssd_cp_2", descricao: "Massa SSD cp 2 (g)" },
        { campo: "massa_imersa_cp_2", descricao: "Massa imersa cp 2 (g)" },
        { campo: "massa_ssd_cp_3", descricao: "Massa SSD cp 3 (g)" },
        { campo: "massa_imersa_cp_3", descricao: "Massa imersa cp 3 (g)" },
      ],
      norma: "DNIT 180/2018-ME §6.4 (volume E; ABNT NBR 15573:2012)",
      nota:
        "Volume por CP via deslocamento em água (m_SSD − m_imersa), método " +
        "SSS da ABNT NBR 15573:2012 a que a DNIT 180/2018-ME §6.1 remete; a " +
        "ficha da NBR 15573 prevê método geométrico para Vv > 7 % (conferir " +
        "a íntegra). Equivalente AASHTO T166. " +
        "Altura e diâmetro registram a geometria (DNIT " +
        "180/2018-ME §6.3).",
    },
    // #2 — Densidade bruta seca média (g/cm³)
    //
    // ρ = média(massas secas) / V_médio
    {
      id: "FE19_densidade_bruta_media_seca",
      output: "densidade_bruta_media_seca",
      formula_tex:
        "\\rho_{seca} = \\frac{\\bar{m}_{seca}}{V_{med}}",
      formula_expr:
        "(massa_seca_cp_1 + massa_seca_cp_2 + massa_seca_cp_3) / 3 / " +
        "volume_medio_cp_cm3",
      vars: [
        { campo: "massa_seca_cp_1", descricao: "Massa seca cp 1 (g)" },
        { campo: "massa_seca_cp_2", descricao: "Massa seca cp 2 (g)" },
        { campo: "massa_seca_cp_3", descricao: "Massa seca cp 3 (g)" },
        { campo: "volume_medio_cp_cm3", descricao: "Volume médio (#1)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Gmb; ABNT NBR 15573:2012)",
      nota:
        "Substitui AASHTO T283 (norma anterior). " +
        "Gmb médio do grupo seco (DNIT 180/2018-ME §6.1): massa seca ÷ " +
        "volume por deslocamento. Valores típicos de CBUQ não são normativos.",
    },
    // #3 — Absorção média volumétrica (%)
    //
    // Abs_i = 100 · (m_SSD,i − m_ar,i) / (m_SSD,i − m_imersa,i)
    {
      id: "FE19_absorcao_media_pct",
      output: "absorcao_media_pct",
      formula_tex:
        "\\text{Abs} = \\frac{100}{3} \\sum_{i=1}^{3} " +
        "\\frac{m_{SSD,i} - m_{ar,i}}{m_{SSD,i} - m_{imersa,i}}",
      formula_expr:
        "((massa_ssd_cp_1 - massa_seca_cp_1) / (massa_ssd_cp_1 - massa_imersa_cp_1) + " +
        "(massa_ssd_cp_2 - massa_seca_cp_2) / (massa_ssd_cp_2 - massa_imersa_cp_2) + " +
        "(massa_ssd_cp_3 - massa_seca_cp_3) / (massa_ssd_cp_3 - massa_imersa_cp_3)) * 100 / 3",
      vars: [
        { campo: "massa_ssd_cp_1", descricao: "Massa SSD cp 1 (g)" },
        { campo: "massa_seca_cp_1", descricao: "Massa seca ao ar cp 1 (g)" },
        { campo: "massa_imersa_cp_1", descricao: "Massa imersa cp 1 (g)" },
        { campo: "massa_ssd_cp_2", descricao: "Massa SSD cp 2 (g)" },
        { campo: "massa_seca_cp_2", descricao: "Massa seca ao ar cp 2 (g)" },
        { campo: "massa_imersa_cp_2", descricao: "Massa imersa cp 2 (g)" },
        { campo: "massa_ssd_cp_3", descricao: "Massa SSD cp 3 (g)" },
        { campo: "massa_seca_cp_3", descricao: "Massa seca ao ar cp 3 (g)" },
        { campo: "massa_imersa_cp_3", descricao: "Massa imersa cp 3 (g)" },
      ],
      norma: "ABNT NBR 15573:2012 (absorção; método da DNIT 180/2018-ME §6.1)",
      nota:
        "Absorção volumétrica por CP: (m_SSD − m_seca)/(m_SSD − m_imersa) " +
        "× 100 (ABNT NBR 15573:2012, ficha; o limite de 2 % escolhe o " +
        "método de pesagem). Equivalente AASHTO T166. " +
        "Não é o grau de saturação da DNIT 180.",
    },
    // T-187 — RT por CP (carga opcional, DNIT 136/2018-ME Eq. 1); precede as médias.
    {
      id: "FE19_rt_seca_1",
      output: "rt_seca_1_mpa",
      formula_tex:
        "RT_{seca,1} = \\frac{2F}{\\pi D H}",
      formula_expr:
        "sum(carga_seca_1_n) > 0 ? 2 * carga_seca_1_n / (3.14159265 * diametro_cp * altura_cp_1) : estabilidade_seca_1",
      vars: [
        { campo: "carga_seca_1_n", descricao: "Carga de ruptura seca cp 1 (N, opcional)" },
        { campo: "diametro_cp", descricao: "Diâmetro do CP (mm)" },
        { campo: "altura_cp_1", descricao: "Altura cp 1 (mm)" },
        { campo: "estabilidade_seca_1", descricao: "RT seca digitada cp 1 (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 Eq. 1 (RT = 2F/(π·D·H)); DNIT 180/2018-ME §7",
      nota:
        "RT do cp 1 seco: com a carga F (N) calcula 2F/(π·D·H), com D e H em mm (resultado em MPa); sem carga usa a RT digitada em estabilidade_seca_1. Novo em 2026-10 (T-187) — antes: a RT só entrava digitada.",
    },
    {
      id: "FE19_rt_seca_2",
      output: "rt_seca_2_mpa",
      formula_tex:
        "RT_{seca,2} = \\frac{2F}{\\pi D H}",
      formula_expr:
        "sum(carga_seca_2_n) > 0 ? 2 * carga_seca_2_n / (3.14159265 * diametro_cp * altura_cp_2) : estabilidade_seca_2",
      vars: [
        { campo: "carga_seca_2_n", descricao: "Carga de ruptura seca cp 2 (N, opcional)" },
        { campo: "diametro_cp", descricao: "Diâmetro do CP (mm)" },
        { campo: "altura_cp_2", descricao: "Altura cp 2 (mm)" },
        { campo: "estabilidade_seca_2", descricao: "RT seca digitada cp 2 (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 Eq. 1 (RT = 2F/(π·D·H)); DNIT 180/2018-ME §7",
      nota:
        "RT do cp 2 seco: com a carga F (N) calcula 2F/(π·D·H), com D e H em mm (resultado em MPa); sem carga usa a RT digitada em estabilidade_seca_2. Novo em 2026-10 (T-187) — antes: a RT só entrava digitada.",
    },
    {
      id: "FE19_rt_seca_3",
      output: "rt_seca_3_mpa",
      formula_tex:
        "RT_{seca,3} = \\frac{2F}{\\pi D H}",
      formula_expr:
        "sum(carga_seca_3_n) > 0 ? 2 * carga_seca_3_n / (3.14159265 * diametro_cp * altura_cp_3) : estabilidade_seca_3",
      vars: [
        { campo: "carga_seca_3_n", descricao: "Carga de ruptura seca cp 3 (N, opcional)" },
        { campo: "diametro_cp", descricao: "Diâmetro do CP (mm)" },
        { campo: "altura_cp_3", descricao: "Altura cp 3 (mm)" },
        { campo: "estabilidade_seca_3", descricao: "RT seca digitada cp 3 (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 Eq. 1 (RT = 2F/(π·D·H)); DNIT 180/2018-ME §7",
      nota:
        "RT do cp 3 seco: com a carga F (N) calcula 2F/(π·D·H), com D e H em mm (resultado em MPa); sem carga usa a RT digitada em estabilidade_seca_3. Novo em 2026-10 (T-187) — antes: a RT só entrava digitada.",
    },
    {
      id: "FE19_rt_cond_1",
      output: "rt_cond_1_mpa",
      formula_tex:
        "RT_{cond,1} = \\frac{2F}{\\pi D H}",
      formula_expr:
        "sum(carga_cond_1_n) > 0 ? 2 * carga_cond_1_n / (3.14159265 * diametro_cp * altura_cond_1) : estabilidade_condicionada_1",
      vars: [
        { campo: "carga_cond_1_n", descricao: "Carga de ruptura cond. cp 1 (N, opcional)" },
        { campo: "diametro_cp", descricao: "Diâmetro do CP (mm)" },
        { campo: "altura_cond_1", descricao: "Altura cp 1 cond. (mm)" },
        { campo: "estabilidade_condicionada_1", descricao: "RT cond. digitada cp 1 (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 Eq. 1 (RT = 2F/(π·D·H)); DNIT 180/2018-ME §7",
      nota:
        "RT do cp 1 condicionado: com a carga F (N) calcula 2F/(π·D·H) usando a altura do próprio CP condicionado (altura_cond_1); sem carga usa a RT digitada em estabilidade_condicionada_1. Novo em 2026-10 (T-187) — antes: a RT só entrava digitada.",
    },
    {
      id: "FE19_rt_cond_2",
      output: "rt_cond_2_mpa",
      formula_tex:
        "RT_{cond,2} = \\frac{2F}{\\pi D H}",
      formula_expr:
        "sum(carga_cond_2_n) > 0 ? 2 * carga_cond_2_n / (3.14159265 * diametro_cp * altura_cond_2) : estabilidade_condicionada_2",
      vars: [
        { campo: "carga_cond_2_n", descricao: "Carga de ruptura cond. cp 2 (N, opcional)" },
        { campo: "diametro_cp", descricao: "Diâmetro do CP (mm)" },
        { campo: "altura_cond_2", descricao: "Altura cp 2 cond. (mm)" },
        { campo: "estabilidade_condicionada_2", descricao: "RT cond. digitada cp 2 (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 Eq. 1 (RT = 2F/(π·D·H)); DNIT 180/2018-ME §7",
      nota:
        "RT do cp 2 condicionado: com a carga F (N) calcula 2F/(π·D·H) usando a altura do próprio CP condicionado (altura_cond_2); sem carga usa a RT digitada em estabilidade_condicionada_2. Novo em 2026-10 (T-187) — antes: a RT só entrava digitada.",
    },
    {
      id: "FE19_rt_cond_3",
      output: "rt_cond_3_mpa",
      formula_tex:
        "RT_{cond,3} = \\frac{2F}{\\pi D H}",
      formula_expr:
        "sum(carga_cond_3_n) > 0 ? 2 * carga_cond_3_n / (3.14159265 * diametro_cp * altura_cond_3) : estabilidade_condicionada_3",
      vars: [
        { campo: "carga_cond_3_n", descricao: "Carga de ruptura cond. cp 3 (N, opcional)" },
        { campo: "diametro_cp", descricao: "Diâmetro do CP (mm)" },
        { campo: "altura_cond_3", descricao: "Altura cp 3 cond. (mm)" },
        { campo: "estabilidade_condicionada_3", descricao: "RT cond. digitada cp 3 (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 Eq. 1 (RT = 2F/(π·D·H)); DNIT 180/2018-ME §7",
      nota:
        "RT do cp 3 condicionado: com a carga F (N) calcula 2F/(π·D·H) usando a altura do próprio CP condicionado (altura_cond_3); sem carga usa a RT digitada em estabilidade_condicionada_3. Novo em 2026-10 (T-187) — antes: a RT só entrava digitada.",
    },
    // #4 — Resistência à tração média do grupo seco (RT, MPa)
    {
      id: "FE19_estabilidade_seca_media",
      output: "estabilidade_seca_media",
      formula_tex:
        "\\bar{S}_{seca} = \\frac{S_1 + S_2 + S_3}{3}",
      formula_expr: "(rt_seca_1_mpa + rt_seca_2_mpa + rt_seca_3_mpa) / 3",
      vars: [
        { campo: "rt_seca_1_mpa", descricao: "RT seca cp 1 (MPa)" },
        { campo: "rt_seca_2_mpa", descricao: "RT seca cp 2 (MPa)" },
        { campo: "rt_seca_3_mpa", descricao: "RT seca cp 3 (MPa)" },
      ],
      norma: "DNIT 180/2018-ME §7 (RT, média de 3 CP; DNIT 136/2018-ME Eq. 1)",
      nota:
        "Corrigido em 2026-10 (T-187) — antes: média das RT digitadas " +
        "(estabilidade_seca_i); agora lê rt_seca_i_mpa (RT pela carga ou " +
        "digitada). RT: média aritmética da resistência à tração por compressão " +
        "diametral dos 3 CP do grupo seco, a 25 °C (DNIT 180/2018-ME §7). " +
        "Equivalente AASHTO T283.",
    },
    // #5 — Resistência à tração média do grupo condicionado (RTc, MPa)
    {
      id: "FE19_estabilidade_condicionada_media",
      output: "estabilidade_condicionada_media",
      formula_tex:
        "\\bar{S}_{cond} = \\frac{C_1 + C_2 + C_3}{3}",
      formula_expr: "(rt_cond_1_mpa + rt_cond_2_mpa + rt_cond_3_mpa) / 3",
      vars: [
        { campo: "rt_cond_1_mpa", descricao: "RT condicionada cp 1 (MPa)" },
        { campo: "rt_cond_2_mpa", descricao: "RT condicionada cp 2 (MPa)" },
        { campo: "rt_cond_3_mpa", descricao: "RT condicionada cp 3 (MPa)" },
      ],
      norma: "DNIT 180/2018-ME §7 (RTc, média de 3 CP)",
      nota:
        "Corrigido em 2026-10 (T-187) — antes: média das RT digitadas " +
        "(estabilidade_condicionada_i); agora lê rt_cond_i_mpa (RT pela " +
        "carga ou digitada). RTc: média aritmética da resistência à tração por compressão " +
        "diametral dos 3 CP condicionados (vácuo, congelamento −18 ± 3 °C " +
        "por no mínimo 16 h, banho a 60 ± 1 °C por 24 ± 1 h, banho a " +
        "25 ± 1 °C por 2 a 3 h; DNIT 180/2018-ME §6.5). Equivalente AASHTO " +
        "T283.",
    },
    // #6 — DUI (%) — R9 compulsório
    //
    // DUI = (S_cond / S_seca) × 100
    {
      id: "FE19_dui_pct",
      output: "dui_pct",
      formula_tex:
        "\\text{DUI} = \\frac{\\bar{S}_{cond}}{\\bar{S}_{seca}} \\times 100",
      formula_expr:
        "(estabilidade_condicionada_media / estabilidade_seca_media) * 100",
      vars: [
        { campo: "estabilidade_condicionada_media", descricao: "Resistência média cond (#5)" },
        { campo: "estabilidade_seca_media", descricao: "Resistência média seca (#4)" },
      ],
      norma: "DNIT 180/2018-ME §7 (Eq. 5, RRT)",
      nota:
        "Razão de resistência à tração retida (RRT, %) = RTc/RT × 100 " +
        "(DNIT 180/2018-ME §7). RRT abaixo do limite do projeto/contrato: " +
        "refazer alterando componentes ou com melhorador de adesividade " +
        "(180 §7; DNIT 031/2024-ES §5.1.3). Equivalente AASHTO T283.",
    },
    // #7 — Perda de resistência (%)
    //
    // Perda = 100 - DUI
    {
      id: "FE19_perda_resistencia_pct",
      output: "perda_resistencia_pct",
      formula_tex: "\\text{Perda} = 100 - \\text{DUI}",
      formula_expr: "100 - dui_pct",
      vars: [{ campo: "dui_pct", descricao: "DUI (#6)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui AASHTO T283 (norma anterior). " +
        "Indicador interno (não normativo): complemento da RRT (100 − RRT). " +
        "A DNIT 180/2018-ME define apenas a RRT (§7); não há limite " +
        "normativo para a perda.",
    },
    // #8 — Desvio máximo dentro do grupo seco (%)
    //
    // Verifica uniformidade dos 3 corpos secos.
    {
      id: "FE19_desvio_max_seco_pct",
      output: "desvio_max_seco_pct",
      formula_tex:
        "\\Delta_{max} = \\frac{\\max_i |S_i - \\bar{S}_{seca}|}" +
        "{\\bar{S}_{seca}} \\times 100",
      formula_expr:
        "max(abs(rt_seca_1_mpa - estabilidade_seca_media), " +
        "abs(rt_seca_2_mpa - estabilidade_seca_media), " +
        "abs(rt_seca_3_mpa - estabilidade_seca_media)) " +
        "/ estabilidade_seca_media * 100",
      vars: [
        { campo: "rt_seca_1_mpa", descricao: "RT seca cp 1 (MPa)" },
        { campo: "rt_seca_2_mpa", descricao: "RT seca cp 2 (MPa)" },
        { campo: "rt_seca_3_mpa", descricao: "RT seca cp 3 (MPa)" },
        { campo: "estabilidade_seca_media", descricao: "Resistência média seca (#4)" },
      ],
      norma:
        "DNIT 136/2018-ME §6 (critério ± 10 %, invocado pela DNIT 180/2018-ME §7)",
      nota:
        "Substitui AASHTO T283 (norma anterior). " +
        "Desvio máximo de cada CP em relação à média do grupo seco. " +
        "Critério normativo: cada valor individual dentro de ± 10 % da " +
        "média (DNIT 136/2018-ME §6, exigido pela DNIT 180/2018-ME §7). " +
        "Corrigido em 2026-10 (T-187) — passa a ler rt_seca_i_mpa; o " +
        "critério por CP, seco e condicionado, está em rt_*_desvio_pct e " +
        "rt_desvio_status (este é o resumo do grupo seco).",
    },
    // #9 — Status: RRT ≥ RRT_min configurada (limite_aceite dui_rrt; default
    // 70 % DNIT 031/2024-ES Tab. 4) — T-182. Sem limite injetado → null.
    {
      id: "FE19_dui_status",
      output: "dui_status",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & \\text{RRT} \\geq \\text{RRT}_{min} \\\\" +
        " 0 & \\text{RRT} < \\text{RRT}_{min} \\end{cases}",
      formula_expr: "dui_pct >= lim_dui_rrt_min ? 1 : 0",
      vars: [
        { campo: "dui_pct", descricao: "DUI/RRT (#6)" },
        {
          campo: "lim_dui_rrt_min",
          descricao:
            "RRT mínima configurada (limite_aceite dui_rrt; default 70 % DNIT 031/2024-ES Tab. 4)",
        },
      ],
      norma: "DNIT 180/2018-ME (método) · DNIT 031/2024-ES Tab. 4 (RRT ≥ 70 %)",
      nota:
        "Limite contratual configurável por obra (tipo dui_rrt, T-182). " +
        "Default = norma DNIT (70 %); " +
        "obra que queira RRT > 0,75 configura 75 (só mais restritivo). Antes " +
        "de 2026-10: `dui_pct > 75 ? 1 : 0` hardcoded. Método equivalente: " +
        "AASHTO T283. Resultado 0 = investigar aditivo anti-stripping.",
    },
    // #10 — Volume de vazios (%) — faixa "VV [7 ± 1%]"
    {
      id: "FE19_vol_vv_pct",
      output: "vol_vv_pct",
      formula_tex:
        "V_v = 100 - \\frac{\\rho_{seca}}{G_{mm}} \\times 100",
      formula_expr:
        "100 - densidade_bruta_media_seca / gmm_referencia * 100",
      vars: [
        { campo: "densidade_bruta_media_seca", descricao: "Densidade seca média (#2)" },
        { campo: "gmm_referencia", descricao: "Gmm do projeto (atributo)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Eq. 1)",
      nota:
        "Substitui AASHTO T283 (norma anterior). " +
        "Volume de vazios com ar (Var) do grupo seco a partir da média da " +
        "Gmb (DNIT 180/2018-ME §6.1, Eq. 1); a norma exige o cálculo de " +
        "cada um dos seis CP — T-187 acrescentou var_seco_i_pct e " +
        "var_cond_i_pct por CP; este é o resumo da média do grupo seco. " +
        "Gmm: ABNT NBR 15619:2016. Sem gmm_referencia → null.",
    },
    // #11 — Status Vv (7 ± 1% → 6-8%)
    {
      id: "FE19_vol_status_vv",
      output: "vol_status_vv",
      formula_expr: "vol_vv_pct >= 6 && vol_vv_pct <= 8 ? 1 : 0",
      vars: [{ campo: "vol_vv_pct", descricao: "Vv (#10)" }],
      norma: "DNIT 180/2018-ME §5 b)",
      nota:
        "Faixa de referência '7 ± 1%'. " +
        "Vazios 7 % ± 1 % (DNIT 180/2018-ME §5 b) e §6.1): " +
        "cada um dos seis CP deve estar entre 6 % e 8 %. Esta ficha avalia " +
        "a média do grupo seco.",
    },
    // T-187 — Var por CP, conjunto condicionado, saturação exata e desvios ±10 %
    {
      id: "FE19_gmb_seco_1",
      output: "gmb_seco_1",
      formula_tex:
        "G_{mb,1} = \\frac{A}{C - B}",
      formula_expr:
        "massa_seca_cp_1 / (massa_ssd_cp_1 - massa_imersa_cp_1)",
      vars: [
        { campo: "massa_seca_cp_1", descricao: "Massa seca cp 1 (g)" },
        { campo: "massa_ssd_cp_1", descricao: "Massa SSD cp 1 (g)" },
        { campo: "massa_imersa_cp_1", descricao: "Massa imersa cp 1 (g)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Gmb por CP; ABNT NBR 15573:2012)",
      nota:
        "Gmb do cp 1 seco: massa seca ÷ volume por deslocamento (SSD − imersa). Novo em 2026-10 (T-187) — antes: só a média do grupo (densidade_bruta_media_seca).",
    },
    {
      id: "FE19_var_seco_1_pct",
      output: "var_seco_1_pct",
      formula_tex:
        "V_{ar,1} = \\left(1 - \\frac{G_{mb,1}}{G_{mm}}\\right) \\times 100",
      formula_expr:
        "(1 - gmb_seco_1 / gmm_referencia) * 100",
      vars: [
        { campo: "gmb_seco_1", descricao: "Gmb cp 1 seco" },
        { campo: "gmm_referencia", descricao: "Gmm de referência (FE34)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Eq. 1, Var por CP)",
      nota:
        "Volume de vazios com ar do cp 1 seco, em %. Sem gmm_referencia → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_var_seco_1_status",
      output: "var_seco_1_status",
      formula_expr:
        "var_seco_1_pct >= 6 && var_seco_1_pct <= 8 ? 1 : 0",
      vars: [
        { campo: "var_seco_1_pct", descricao: "Var cp 1 seco (%)" },
      ],
      norma: "DNIT 180/2018-ME §5 b) e §6.1",
      nota:
        "Vazios 7 % ± 1 %: cada um dos seis CP deve estar entre 6 % e 8 % (180 §5 b, §6.1). 1 = dentro, 0 = fora; sem Gmm → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_gmb_seco_2",
      output: "gmb_seco_2",
      formula_tex:
        "G_{mb,2} = \\frac{A}{C - B}",
      formula_expr:
        "massa_seca_cp_2 / (massa_ssd_cp_2 - massa_imersa_cp_2)",
      vars: [
        { campo: "massa_seca_cp_2", descricao: "Massa seca cp 2 (g)" },
        { campo: "massa_ssd_cp_2", descricao: "Massa SSD cp 2 (g)" },
        { campo: "massa_imersa_cp_2", descricao: "Massa imersa cp 2 (g)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Gmb por CP; ABNT NBR 15573:2012)",
      nota:
        "Gmb do cp 2 seco: massa seca ÷ volume por deslocamento (SSD − imersa). Novo em 2026-10 (T-187) — antes: só a média do grupo (densidade_bruta_media_seca).",
    },
    {
      id: "FE19_var_seco_2_pct",
      output: "var_seco_2_pct",
      formula_tex:
        "V_{ar,2} = \\left(1 - \\frac{G_{mb,2}}{G_{mm}}\\right) \\times 100",
      formula_expr:
        "(1 - gmb_seco_2 / gmm_referencia) * 100",
      vars: [
        { campo: "gmb_seco_2", descricao: "Gmb cp 2 seco" },
        { campo: "gmm_referencia", descricao: "Gmm de referência (FE34)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Eq. 1, Var por CP)",
      nota:
        "Volume de vazios com ar do cp 2 seco, em %. Sem gmm_referencia → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_var_seco_2_status",
      output: "var_seco_2_status",
      formula_expr:
        "var_seco_2_pct >= 6 && var_seco_2_pct <= 8 ? 1 : 0",
      vars: [
        { campo: "var_seco_2_pct", descricao: "Var cp 2 seco (%)" },
      ],
      norma: "DNIT 180/2018-ME §5 b) e §6.1",
      nota:
        "Vazios 7 % ± 1 %: cada um dos seis CP deve estar entre 6 % e 8 % (180 §5 b, §6.1). 1 = dentro, 0 = fora; sem Gmm → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_gmb_seco_3",
      output: "gmb_seco_3",
      formula_tex:
        "G_{mb,3} = \\frac{A}{C - B}",
      formula_expr:
        "massa_seca_cp_3 / (massa_ssd_cp_3 - massa_imersa_cp_3)",
      vars: [
        { campo: "massa_seca_cp_3", descricao: "Massa seca cp 3 (g)" },
        { campo: "massa_ssd_cp_3", descricao: "Massa SSD cp 3 (g)" },
        { campo: "massa_imersa_cp_3", descricao: "Massa imersa cp 3 (g)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Gmb por CP; ABNT NBR 15573:2012)",
      nota:
        "Gmb do cp 3 seco: massa seca ÷ volume por deslocamento (SSD − imersa). Novo em 2026-10 (T-187) — antes: só a média do grupo (densidade_bruta_media_seca).",
    },
    {
      id: "FE19_var_seco_3_pct",
      output: "var_seco_3_pct",
      formula_tex:
        "V_{ar,3} = \\left(1 - \\frac{G_{mb,3}}{G_{mm}}\\right) \\times 100",
      formula_expr:
        "(1 - gmb_seco_3 / gmm_referencia) * 100",
      vars: [
        { campo: "gmb_seco_3", descricao: "Gmb cp 3 seco" },
        { campo: "gmm_referencia", descricao: "Gmm de referência (FE34)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Eq. 1, Var por CP)",
      nota:
        "Volume de vazios com ar do cp 3 seco, em %. Sem gmm_referencia → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_var_seco_3_status",
      output: "var_seco_3_status",
      formula_expr:
        "var_seco_3_pct >= 6 && var_seco_3_pct <= 8 ? 1 : 0",
      vars: [
        { campo: "var_seco_3_pct", descricao: "Var cp 3 seco (%)" },
      ],
      norma: "DNIT 180/2018-ME §5 b) e §6.1",
      nota:
        "Vazios 7 % ± 1 %: cada um dos seis CP deve estar entre 6 % e 8 % (180 §5 b, §6.1). 1 = dentro, 0 = fora; sem Gmm → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_vol_cond_1_cm3",
      output: "vol_cond_1_cm3",
      formula_tex:
        "E_{1} = C - B",
      formula_expr:
        "massa_ssd_cond_1 - massa_imersa_cond_1",
      vars: [
        { campo: "massa_ssd_cond_1", descricao: "Massa SSD cp 1 cond. (g)" },
        { campo: "massa_imersa_cond_1", descricao: "Massa imersa cp 1 cond. (g)" },
      ],
      norma: "DNIT 180/2018-ME §6.4 (volume E = C − B)",
      nota:
        "Volume do cp 1 condicionado por deslocamento em água (g/cm³ ≈ g, água a ~1 g/cm³). Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_gmb_cond_1",
      output: "gmb_cond_1",
      formula_tex:
        "G_{mb,c1} = \\frac{A}{E}",
      formula_expr:
        "massa_seca_cond_1 / vol_cond_1_cm3",
      vars: [
        { campo: "massa_seca_cond_1", descricao: "Massa seca cp 1 cond. (g)" },
        { campo: "vol_cond_1_cm3", descricao: "Volume cp 1 cond. (cm³)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Gmb por CP; ABNT NBR 15573:2012)",
      nota:
        "Gmb do cp 1 condicionado: massa seca ÷ volume por deslocamento. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_var_cond_1_pct",
      output: "var_cond_1_pct",
      formula_tex:
        "V_{ar,c1} = \\left(1 - \\frac{G_{mb,c1}}{G_{mm}}\\right) \\times 100",
      formula_expr:
        "(1 - gmb_cond_1 / gmm_referencia) * 100",
      vars: [
        { campo: "gmb_cond_1", descricao: "Gmb cp 1 cond." },
        { campo: "gmm_referencia", descricao: "Gmm de referência (FE34)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Eq. 1, Var por CP)",
      nota:
        "Volume de vazios com ar do cp 1 condicionado, em %. Sem gmm_referencia → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_var_cond_1_status",
      output: "var_cond_1_status",
      formula_expr:
        "var_cond_1_pct >= 6 && var_cond_1_pct <= 8 ? 1 : 0",
      vars: [
        { campo: "var_cond_1_pct", descricao: "Var cp 1 cond. (%)" },
      ],
      norma: "DNIT 180/2018-ME §5 b) e §6.1",
      nota:
        "Vazios 7 % ± 1 %: cada um dos seis CP deve estar entre 6 % e 8 % (180 §5 b, §6.1). 1 = dentro, 0 = fora; sem Gmm → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_grau_saturacao_cond_1_pct",
      output: "grau_saturacao_cond_1_pct",
      formula_tex:
        "S_{1} = 100 \\cdot \\frac{B' - A}{(C - B) - A / G_{mm}}",
      formula_expr:
        "100 * (massa_vacuo_cond_1 - massa_seca_cond_1) / ((massa_ssd_cond_1 - massa_imersa_cond_1) - massa_seca_cond_1 / gmm_referencia)",
      vars: [
        { campo: "massa_vacuo_cond_1", descricao: "Massa após vácuo cp 1 (g, B')" },
        { campo: "massa_seca_cond_1", descricao: "Massa seca cp 1 cond. (g, A)" },
        { campo: "massa_ssd_cond_1", descricao: "Massa SSD cp 1 cond. (g, C)" },
        { campo: "massa_imersa_cond_1", descricao: "Massa imersa cp 1 cond. (g, B)" },
        { campo: "gmm_referencia", descricao: "Gmm de referência (FE34)" },
      ],
      norma: "DNIT 180/2018-ME §6.4 Eq. 2 e §6.5 e)–f) Eq. 3–4",
      nota:
        "Grau de saturação S do cp 1 condicionado: S = 100·J/Va, com J = (B' − A)/0,99707 e Va = E·Var/100, E = (C − B)/0,99707 (volume) e Var = 100·(1 − Gmb/Gmm). Como o fator 0,99707 (massa específica da água) cancela, S = 100·(B' − A)/(E − A/Gmm), com E = C − B (cm³) e Gmm adimensional (FE34). Sem gmm_referencia → null. Corrigido em 2026-10 (T-187) — antes: grau_saturacao_pct, aproximação com a massa SSD do grupo seco.",
    },
    {
      id: "FE19_grau_saturacao_cond_1_status",
      output: "grau_saturacao_cond_1_status",
      formula_expr:
        "grau_saturacao_cond_1_pct >= 55 && grau_saturacao_cond_1_pct <= 80 ? 1 : 0",
      vars: [
        { campo: "grau_saturacao_cond_1_pct", descricao: "Saturação cp 1 cond. (%)" },
      ],
      norma: "DNIT 180/2018-ME §6.5 f)",
      nota:
        "Janela de saturação 55 % a 80 % (180 §6.5 f)): abaixo de 55 % refazer com mais vácuo ou tempo; acima de 80 % o CP é descartado. É condição de validade do ensaio, não limite de aceitação; vale por CP condicionado. 1 = dentro, 0 = fora; sem Gmm → null. Corrigido em 2026-10 (T-187) — antes: grau_saturacao_status lia a aproximação do grupo seco.",
    },
    {
      id: "FE19_vol_cond_2_cm3",
      output: "vol_cond_2_cm3",
      formula_tex:
        "E_{2} = C - B",
      formula_expr:
        "massa_ssd_cond_2 - massa_imersa_cond_2",
      vars: [
        { campo: "massa_ssd_cond_2", descricao: "Massa SSD cp 2 cond. (g)" },
        { campo: "massa_imersa_cond_2", descricao: "Massa imersa cp 2 cond. (g)" },
      ],
      norma: "DNIT 180/2018-ME §6.4 (volume E = C − B)",
      nota:
        "Volume do cp 2 condicionado por deslocamento em água (g/cm³ ≈ g, água a ~1 g/cm³). Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_gmb_cond_2",
      output: "gmb_cond_2",
      formula_tex:
        "G_{mb,c2} = \\frac{A}{E}",
      formula_expr:
        "massa_seca_cond_2 / vol_cond_2_cm3",
      vars: [
        { campo: "massa_seca_cond_2", descricao: "Massa seca cp 2 cond. (g)" },
        { campo: "vol_cond_2_cm3", descricao: "Volume cp 2 cond. (cm³)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Gmb por CP; ABNT NBR 15573:2012)",
      nota:
        "Gmb do cp 2 condicionado: massa seca ÷ volume por deslocamento. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_var_cond_2_pct",
      output: "var_cond_2_pct",
      formula_tex:
        "V_{ar,c2} = \\left(1 - \\frac{G_{mb,c2}}{G_{mm}}\\right) \\times 100",
      formula_expr:
        "(1 - gmb_cond_2 / gmm_referencia) * 100",
      vars: [
        { campo: "gmb_cond_2", descricao: "Gmb cp 2 cond." },
        { campo: "gmm_referencia", descricao: "Gmm de referência (FE34)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Eq. 1, Var por CP)",
      nota:
        "Volume de vazios com ar do cp 2 condicionado, em %. Sem gmm_referencia → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_var_cond_2_status",
      output: "var_cond_2_status",
      formula_expr:
        "var_cond_2_pct >= 6 && var_cond_2_pct <= 8 ? 1 : 0",
      vars: [
        { campo: "var_cond_2_pct", descricao: "Var cp 2 cond. (%)" },
      ],
      norma: "DNIT 180/2018-ME §5 b) e §6.1",
      nota:
        "Vazios 7 % ± 1 %: cada um dos seis CP deve estar entre 6 % e 8 % (180 §5 b, §6.1). 1 = dentro, 0 = fora; sem Gmm → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_grau_saturacao_cond_2_pct",
      output: "grau_saturacao_cond_2_pct",
      formula_tex:
        "S_{2} = 100 \\cdot \\frac{B' - A}{(C - B) - A / G_{mm}}",
      formula_expr:
        "100 * (massa_vacuo_cond_2 - massa_seca_cond_2) / ((massa_ssd_cond_2 - massa_imersa_cond_2) - massa_seca_cond_2 / gmm_referencia)",
      vars: [
        { campo: "massa_vacuo_cond_2", descricao: "Massa após vácuo cp 2 (g, B')" },
        { campo: "massa_seca_cond_2", descricao: "Massa seca cp 2 cond. (g, A)" },
        { campo: "massa_ssd_cond_2", descricao: "Massa SSD cp 2 cond. (g, C)" },
        { campo: "massa_imersa_cond_2", descricao: "Massa imersa cp 2 cond. (g, B)" },
        { campo: "gmm_referencia", descricao: "Gmm de referência (FE34)" },
      ],
      norma: "DNIT 180/2018-ME §6.4 Eq. 2 e §6.5 e)–f) Eq. 3–4",
      nota:
        "Grau de saturação S do cp 2 condicionado: S = 100·J/Va, com J = (B' − A)/0,99707 e Va = E·Var/100, E = (C − B)/0,99707 (volume) e Var = 100·(1 − Gmb/Gmm). Como o fator 0,99707 (massa específica da água) cancela, S = 100·(B' − A)/(E − A/Gmm), com E = C − B (cm³) e Gmm adimensional (FE34). Sem gmm_referencia → null. Corrigido em 2026-10 (T-187) — antes: grau_saturacao_pct, aproximação com a massa SSD do grupo seco.",
    },
    {
      id: "FE19_grau_saturacao_cond_2_status",
      output: "grau_saturacao_cond_2_status",
      formula_expr:
        "grau_saturacao_cond_2_pct >= 55 && grau_saturacao_cond_2_pct <= 80 ? 1 : 0",
      vars: [
        { campo: "grau_saturacao_cond_2_pct", descricao: "Saturação cp 2 cond. (%)" },
      ],
      norma: "DNIT 180/2018-ME §6.5 f)",
      nota:
        "Janela de saturação 55 % a 80 % (180 §6.5 f)): abaixo de 55 % refazer com mais vácuo ou tempo; acima de 80 % o CP é descartado. É condição de validade do ensaio, não limite de aceitação; vale por CP condicionado. 1 = dentro, 0 = fora; sem Gmm → null. Corrigido em 2026-10 (T-187) — antes: grau_saturacao_status lia a aproximação do grupo seco.",
    },
    {
      id: "FE19_vol_cond_3_cm3",
      output: "vol_cond_3_cm3",
      formula_tex:
        "E_{3} = C - B",
      formula_expr:
        "massa_ssd_cond_3 - massa_imersa_cond_3",
      vars: [
        { campo: "massa_ssd_cond_3", descricao: "Massa SSD cp 3 cond. (g)" },
        { campo: "massa_imersa_cond_3", descricao: "Massa imersa cp 3 cond. (g)" },
      ],
      norma: "DNIT 180/2018-ME §6.4 (volume E = C − B)",
      nota:
        "Volume do cp 3 condicionado por deslocamento em água (g/cm³ ≈ g, água a ~1 g/cm³). Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_gmb_cond_3",
      output: "gmb_cond_3",
      formula_tex:
        "G_{mb,c3} = \\frac{A}{E}",
      formula_expr:
        "massa_seca_cond_3 / vol_cond_3_cm3",
      vars: [
        { campo: "massa_seca_cond_3", descricao: "Massa seca cp 3 cond. (g)" },
        { campo: "vol_cond_3_cm3", descricao: "Volume cp 3 cond. (cm³)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Gmb por CP; ABNT NBR 15573:2012)",
      nota:
        "Gmb do cp 3 condicionado: massa seca ÷ volume por deslocamento. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_var_cond_3_pct",
      output: "var_cond_3_pct",
      formula_tex:
        "V_{ar,c3} = \\left(1 - \\frac{G_{mb,c3}}{G_{mm}}\\right) \\times 100",
      formula_expr:
        "(1 - gmb_cond_3 / gmm_referencia) * 100",
      vars: [
        { campo: "gmb_cond_3", descricao: "Gmb cp 3 cond." },
        { campo: "gmm_referencia", descricao: "Gmm de referência (FE34)" },
      ],
      norma: "DNIT 180/2018-ME §6.1 (Eq. 1, Var por CP)",
      nota:
        "Volume de vazios com ar do cp 3 condicionado, em %. Sem gmm_referencia → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_var_cond_3_status",
      output: "var_cond_3_status",
      formula_expr:
        "var_cond_3_pct >= 6 && var_cond_3_pct <= 8 ? 1 : 0",
      vars: [
        { campo: "var_cond_3_pct", descricao: "Var cp 3 cond. (%)" },
      ],
      norma: "DNIT 180/2018-ME §5 b) e §6.1",
      nota:
        "Vazios 7 % ± 1 %: cada um dos seis CP deve estar entre 6 % e 8 % (180 §5 b, §6.1). 1 = dentro, 0 = fora; sem Gmm → null. Novo em 2026-10 (T-187).",
    },
    {
      id: "FE19_grau_saturacao_cond_3_pct",
      output: "grau_saturacao_cond_3_pct",
      formula_tex:
        "S_{3} = 100 \\cdot \\frac{B' - A}{(C - B) - A / G_{mm}}",
      formula_expr:
        "100 * (massa_vacuo_cond_3 - massa_seca_cond_3) / ((massa_ssd_cond_3 - massa_imersa_cond_3) - massa_seca_cond_3 / gmm_referencia)",
      vars: [
        { campo: "massa_vacuo_cond_3", descricao: "Massa após vácuo cp 3 (g, B')" },
        { campo: "massa_seca_cond_3", descricao: "Massa seca cp 3 cond. (g, A)" },
        { campo: "massa_ssd_cond_3", descricao: "Massa SSD cp 3 cond. (g, C)" },
        { campo: "massa_imersa_cond_3", descricao: "Massa imersa cp 3 cond. (g, B)" },
        { campo: "gmm_referencia", descricao: "Gmm de referência (FE34)" },
      ],
      norma: "DNIT 180/2018-ME §6.4 Eq. 2 e §6.5 e)–f) Eq. 3–4",
      nota:
        "Grau de saturação S do cp 3 condicionado: S = 100·J/Va, com J = (B' − A)/0,99707 e Va = E·Var/100, E = (C − B)/0,99707 (volume) e Var = 100·(1 − Gmb/Gmm). Como o fator 0,99707 (massa específica da água) cancela, S = 100·(B' − A)/(E − A/Gmm), com E = C − B (cm³) e Gmm adimensional (FE34). Sem gmm_referencia → null. Corrigido em 2026-10 (T-187) — antes: grau_saturacao_pct, aproximação com a massa SSD do grupo seco.",
    },
    {
      id: "FE19_grau_saturacao_cond_3_status",
      output: "grau_saturacao_cond_3_status",
      formula_expr:
        "grau_saturacao_cond_3_pct >= 55 && grau_saturacao_cond_3_pct <= 80 ? 1 : 0",
      vars: [
        { campo: "grau_saturacao_cond_3_pct", descricao: "Saturação cp 3 cond. (%)" },
      ],
      norma: "DNIT 180/2018-ME §6.5 f)",
      nota:
        "Janela de saturação 55 % a 80 % (180 §6.5 f)): abaixo de 55 % refazer com mais vácuo ou tempo; acima de 80 % o CP é descartado. É condição de validade do ensaio, não limite de aceitação; vale por CP condicionado. 1 = dentro, 0 = fora; sem Gmm → null. Corrigido em 2026-10 (T-187) — antes: grau_saturacao_status lia a aproximação do grupo seco.",
    },
    {
      id: "FE19_rt_seca_1_desvio_pct",
      output: "rt_seca_1_desvio_pct",
      formula_tex:
        "\\Delta_{seca,1} = \\frac{|RT_{1} - \\overline{RT}|}{\\overline{RT}} \\times 100",
      formula_expr:
        "abs(rt_seca_1_mpa - estabilidade_seca_media) / estabilidade_seca_media * 100",
      vars: [
        { campo: "rt_seca_1_mpa", descricao: "RT cp 1 seco (MPa)" },
        { campo: "estabilidade_seca_media", descricao: "RT média do grupo seco (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 (± 10 % da média, exigido pela DNIT 180/2018-ME §7)",
      nota:
        "Desvio do cp 1 seco em relação à média do próprio grupo, em %. Critério normativo: cada valor individual dentro de ± 10 % da média (136 §6). Novo em 2026-10 (T-187) — antes: só o desvio máximo do grupo seco.",
    },
    {
      id: "FE19_rt_seca_2_desvio_pct",
      output: "rt_seca_2_desvio_pct",
      formula_tex:
        "\\Delta_{seca,2} = \\frac{|RT_{2} - \\overline{RT}|}{\\overline{RT}} \\times 100",
      formula_expr:
        "abs(rt_seca_2_mpa - estabilidade_seca_media) / estabilidade_seca_media * 100",
      vars: [
        { campo: "rt_seca_2_mpa", descricao: "RT cp 2 seco (MPa)" },
        { campo: "estabilidade_seca_media", descricao: "RT média do grupo seco (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 (± 10 % da média, exigido pela DNIT 180/2018-ME §7)",
      nota:
        "Desvio do cp 2 seco em relação à média do próprio grupo, em %. Critério normativo: cada valor individual dentro de ± 10 % da média (136 §6). Novo em 2026-10 (T-187) — antes: só o desvio máximo do grupo seco.",
    },
    {
      id: "FE19_rt_seca_3_desvio_pct",
      output: "rt_seca_3_desvio_pct",
      formula_tex:
        "\\Delta_{seca,3} = \\frac{|RT_{3} - \\overline{RT}|}{\\overline{RT}} \\times 100",
      formula_expr:
        "abs(rt_seca_3_mpa - estabilidade_seca_media) / estabilidade_seca_media * 100",
      vars: [
        { campo: "rt_seca_3_mpa", descricao: "RT cp 3 seco (MPa)" },
        { campo: "estabilidade_seca_media", descricao: "RT média do grupo seco (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 (± 10 % da média, exigido pela DNIT 180/2018-ME §7)",
      nota:
        "Desvio do cp 3 seco em relação à média do próprio grupo, em %. Critério normativo: cada valor individual dentro de ± 10 % da média (136 §6). Novo em 2026-10 (T-187) — antes: só o desvio máximo do grupo seco.",
    },
    {
      id: "FE19_rt_cond_1_desvio_pct",
      output: "rt_cond_1_desvio_pct",
      formula_tex:
        "\\Delta_{cond,1} = \\frac{|RT_{1} - \\overline{RT}|}{\\overline{RT}} \\times 100",
      formula_expr:
        "abs(rt_cond_1_mpa - estabilidade_condicionada_media) / estabilidade_condicionada_media * 100",
      vars: [
        { campo: "rt_cond_1_mpa", descricao: "RT cp 1 condicionado (MPa)" },
        { campo: "estabilidade_condicionada_media", descricao: "RT média do grupo condicionado (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 (± 10 % da média, exigido pela DNIT 180/2018-ME §7)",
      nota:
        "Desvio do cp 1 condicionado em relação à média do próprio grupo, em %. Critério normativo: cada valor individual dentro de ± 10 % da média (136 §6). Novo em 2026-10 (T-187) — antes: só o desvio máximo do grupo seco.",
    },
    {
      id: "FE19_rt_cond_2_desvio_pct",
      output: "rt_cond_2_desvio_pct",
      formula_tex:
        "\\Delta_{cond,2} = \\frac{|RT_{2} - \\overline{RT}|}{\\overline{RT}} \\times 100",
      formula_expr:
        "abs(rt_cond_2_mpa - estabilidade_condicionada_media) / estabilidade_condicionada_media * 100",
      vars: [
        { campo: "rt_cond_2_mpa", descricao: "RT cp 2 condicionado (MPa)" },
        { campo: "estabilidade_condicionada_media", descricao: "RT média do grupo condicionado (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 (± 10 % da média, exigido pela DNIT 180/2018-ME §7)",
      nota:
        "Desvio do cp 2 condicionado em relação à média do próprio grupo, em %. Critério normativo: cada valor individual dentro de ± 10 % da média (136 §6). Novo em 2026-10 (T-187) — antes: só o desvio máximo do grupo seco.",
    },
    {
      id: "FE19_rt_cond_3_desvio_pct",
      output: "rt_cond_3_desvio_pct",
      formula_tex:
        "\\Delta_{cond,3} = \\frac{|RT_{3} - \\overline{RT}|}{\\overline{RT}} \\times 100",
      formula_expr:
        "abs(rt_cond_3_mpa - estabilidade_condicionada_media) / estabilidade_condicionada_media * 100",
      vars: [
        { campo: "rt_cond_3_mpa", descricao: "RT cp 3 condicionado (MPa)" },
        { campo: "estabilidade_condicionada_media", descricao: "RT média do grupo condicionado (MPa)" },
      ],
      norma: "DNIT 136/2018-ME §6 (± 10 % da média, exigido pela DNIT 180/2018-ME §7)",
      nota:
        "Desvio do cp 3 condicionado em relação à média do próprio grupo, em %. Critério normativo: cada valor individual dentro de ± 10 % da média (136 §6). Novo em 2026-10 (T-187) — antes: só o desvio máximo do grupo seco.",
    },
    {
      id: "FE19_rt_desvio_status",
      output: "rt_desvio_status",
      formula_expr:
        "rt_seca_1_desvio_pct <= 10 && rt_seca_2_desvio_pct <= 10 && rt_seca_3_desvio_pct <= 10 && rt_cond_1_desvio_pct <= 10 && rt_cond_2_desvio_pct <= 10 && rt_cond_3_desvio_pct <= 10 ? 1 : 0",
      vars: [
        { campo: "rt_seca_1_desvio_pct", descricao: "Desvio cp 1 seca (%)" },
        { campo: "rt_seca_2_desvio_pct", descricao: "Desvio cp 2 seca (%)" },
        { campo: "rt_seca_3_desvio_pct", descricao: "Desvio cp 3 seca (%)" },
        { campo: "rt_cond_1_desvio_pct", descricao: "Desvio cp 1 cond (%)" },
        { campo: "rt_cond_2_desvio_pct", descricao: "Desvio cp 2 cond (%)" },
        { campo: "rt_cond_3_desvio_pct", descricao: "Desvio cp 3 cond (%)" },
      ],
      norma: "DNIT 136/2018-ME §6 (± 10 %) via DNIT 180/2018-ME §7",
      nota:
        "1 quando os seis CP (3 secos e 3 condicionados) estão dentro de ± 10 % da média do respectivo grupo; 0 se algum excede (136 §6: o resultado do CP fora deve ser descartado e o ensaio repetido). Sem RT em algum CP → null. Novo em 2026-10 (T-187).",
    },
  ],
  outputs_principais: [
    "dui_pct",
    "dui_status",
    "grau_saturacao_cond_1_pct",
    "grau_saturacao_cond_2_pct",
    "grau_saturacao_cond_3_pct",
    "rt_desvio_status",
  ],
});
