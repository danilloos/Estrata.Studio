/**
 * FE02 — Compactação ISC/CBR e Expansão (T-40.NN.2).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §3 (R5) e §12.
 * Normas principais:
 *   - DNIT 164/2013-ME — compactação
 *   - DNIT 172/2016-ME — ISC e expansão
 *   - AASHTO T99/T193  — equivalentes, só referência
 *
 * Amostras trabalhadas (ABNT NBR 7182:2025 / ABNT NBR 9895:2025) fora desta
 * ficha — T-185 (exigidas pela política do cliente, solos 01/03/05).
 *
 * Família `solos_agregados`, etapa `laboratorio`. Wave 1 — 6ª FE deep-spec
 * (faltam apenas FE20 → T-40.NN.3).
 *
 * **2 abas em spec única flat** (decisão arquitetural T-40.NN.2: `variantes`
 * é para FE20-style alternative faixas; `abas` field nativa fica para T-40.B):
 *   - Aba 1 — Compactação (prefix `comp_*`): 5 pontos Proctor, curva, ótimo
 *   - Aba 2 — ISC/CBR/Expansão (prefix `cbr_*`, `exp_*`, `isc_*`): os 5
 *        CPs da curva (p1..p5, DNIT 172/2016-ME §6.1.4) × 2 penetrações
 *        (2.54/5.08mm, com carga corrigida opcional — §7.3, Anexo B) +
 *        expansão; ISC e expansão finais lidos na umidade ótima (§8.2) e
 *        status pelo limite da camada (SPECS §Qualidade-Formulas-R3 §4)
 *
 * **86 fórmulas** total:
 *   Aba 1 (37): 5 comp_agua + 5 umidade + 5 dens_umida + 5 dens_seca
 *               + 5 umidade stats + 5 dens_seca stats + 7 curva/ótimo
 *   Aba 2 (49): 30 por ponto (cbr_254, cbr_508, cbr_final, exp_delta,
 *               exp_pct, densidade pós-imersão × 5) + isc_final +
 *               isc_expansao_final + 8 estatísticas + classificação +
 *               2 status por camada + 5 exp_p*_status + validação global
 *
 * **Cross-FE dependency:** nenhuma externa. FE02 é self-contained.
 * Internamente: chain Aba 1 → Aba 2 via `comp_umidade_otima` /
 * `comp_umidade_p*` → `isc_final`/`isc_expansao_final` e
 * `comp_curva_com_pico` → `isc_valida_global`. Limites `lim_isc_*`/
 * `lim_exp_*` chegam do leitor genérico (lib/limite_aceite/ficha_gates.ts).
 * Ordem de declaração das fórmulas respeita dependências (calcular()
 * processa em ordem).
 *
 * Implementação: cada fórmula é uma `Formula` conforme `_types.ts`.
 * A UI (assistente e grade de fichas) lê este catálogo e gera campos dinâmicos.
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

// ----------------------------------------------------------------------------
// Catálogo FE02 — const única exportada
// ----------------------------------------------------------------------------

export const FE02_COMPACTACAO_ISC_CBR: FichaSpec = comFaixas({
  fe_code: "FE02",
  familia: "solos_agregados",
  titulo: "Compactação ISC/CBR e Expansão",
  norma_principal: "DNIT 164/2013-ME · DNIT 172/2016-ME",
  descricao_brief:
    "Compactação (DNIT 164/2013-ME, ≥ 5 pontos) + ISC e expansão (DNIT " +
    "172/2016-ME, 96 h de imersão) — caracterização mecânica de solos para " +
    "subleito, reforço, sub-base e base. ISC e expansão são ensaiados nos 5 " +
    "CPs da própria curva e lidos na umidade ótima (DNIT 172/2016-ME §6.1.4 " +
    "e §8.2); o status segue o limite da camada.",
  regras_r: ["R5"],

  // --------------------------------------------------------------------------
  // ATRIBUTOS (11 campos header)
  // --------------------------------------------------------------------------

  atributos: [
    {
      name: "procedencia",
      label: "Procedência",
      tipo: "text",
      required: true,
      tooltip: "Identificação da jazida ou trecho de origem.",
      placeholder: "Jazida Santa Helena / Trecho BR-116 km 142",
    },
    {
      name: "furo",
      label: "Furo/Amostra",
      tipo: "text",
      required: true,
      tooltip: "Identificador de furo de sondagem ou amostra.",
      placeholder: "FH-03 / AM-2026-001",
    },
    {
      name: "profundidade_m",
      label: "Profundidade (m)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      step: 0.1,
      decimals: 2,
      tooltip: "Profundidade de coleta da amostra.",
    },
    {
      name: "material",
      label: "Material",
      tipo: "select",
      required: true,
      options: [
        { value: "areia", label: "Areia" },
        { value: "argila", label: "Argila" },
        { value: "silte", label: "Silte" },
        { value: "mistura", label: "Mistura" },
      ],
      tooltip: "Classificação granulométrica predominante.",
    },
    {
      name: "pct_retido_4",
      label: "% Retido #4",
      tipo: "number",
      min: 0,
      max: 100,
      step: 0.1,
      decimals: 1,
      tooltip:
        "Porcentagem retida na peneira de 4,8 mm (nº 4). Material retido na " +
        "peneira de 19 mm é substituído por igual massa passante na de 19 mm " +
        "e retida na de 4,8 mm (DNIT 164/2013-ME §4.2).",
    },
    {
      // SPECS §Qualidade-Formulas-R3 §4 (Ruling R3-10): a ficha é por camada;
      // os limites ficam por obra no limite_aceite tipo isc_expansao.
      name: "camada",
      label: "Camada",
      tipo: "select",
      required: true,
      options: [
        { value: "aterro_corpo", label: "Aterro — corpo" },
        { value: "aterro_camada_final", label: "Aterro — camada final" },
        { value: "reforco", label: "Reforço do subleito" },
        { value: "sub_base", label: "Sub-base" },
        { value: "base", label: "Base" },
      ],
      tooltip:
        "Camada a que o material se destina. Limites de ISC e expansão por " +
        "camada: limite_aceite tipo isc_expansao.",
      tooltip_long:
        "política do cliente, (solos 01/03/05/07/08): aterro (DNIT 108/2009-ES), " +
        "reforço do subleito (DNIT 138/2010-ES), sub-base (DNIT 139/2010-ES) e " +
        "base (DNIT 141/2022-ES). Os limites mínimos de ISC e máximos de " +
        "expansão por camada são configurados por obra no limite_aceite tipo " +
        "isc_expansao. Sem camada, os status de ISC e expansão ficam vazios.",
    },
    {
      name: "energia",
      label: "Energia de compactação",
      tipo: "select",
      required: true,
      default: "NORMAL",
      options: [
        { value: "NORMAL", label: "Normal — Método A (12 golpes/camada)" },
        { value: "INTERMEDIARIA", label: "Intermediária — Método B (26 golpes/camada)" },
        { value: "MODIFICADA", label: "Modificada — Método C (55 golpes/camada)" },
      ],
      tooltip:
        "DNIT 164/2013-ME §6: Método A/Normal = 12 golpes por camada; Método " +
        "B/Intermediária = 26; Método C/Modificada = 55. Sempre em 5 camadas " +
        "(§5), com no mínimo 5 pontos para caracterizar a curva (§5.4). A " +
        "DNIT 172/2016-ME §6.1.1 associa 12 golpes a subleito, 26 a sub-base " +
        "e 55 a base; a energia por camada é fixada pelo contrato " +
        "(política do cliente, solos 01/solos 05).",
    },
    {
      name: "num_golpes",
      label: "Nº Golpes por camada",
      tipo: "number",
      default: 12,
      min: 1,
      max: 100,
      tooltip:
        "Golpes POR CAMADA conforme a energia (DNIT 164/2013-ME §6.1-6.3): " +
        "12 = Normal (Método A), 26 = Intermediária (Método B), 55 = " +
        "Modificada (Método C). CORRIGIDO em 2026-08-29: o texto anterior " +
        "dizia '12 (intermediária), 25 (normal)', invertendo as energias e " +
        "usando 25, que não corresponde a nenhum método da norma.",
    },
    {
      name: "volume_cilindro",
      label: "Volume cilindro (cm³)",
      tipo: "number",
      required: true,
      default: 2085,
      min: 100,
      max: 5000,
      decimals: 1,
      tooltip:
        "Volume do solo compactado = capacidade do molde com o disco " +
        "espaçador (DNIT 164/2013-ME §3 a)-b), §7.2 a)): Ø 15,24 cm × " +
        "(17,78 − 6,35) cm ≈ 2085 cm³. Usar o volume aferido do molde. O " +
        "molde de 4\" (944 cm³, AASHTO T99) não é o da DNIT 164.",
    },
    {
      name: "cbr_carga_padrao_254",
      label: "Carga padrão CBR 2.54mm (kN)",
      tipo: "number",
      required: true,
      default: 13.32,
      min: 1,
      max: 100,
      decimals: 2,
      tooltip:
        "DNIT 172/2016-ME Tabela 3: pressão padrão a 2,54 mm (0,1\") = " +
        "70,31 kgf/cm², a da brita padrão de ISC 100 %. Pistão de Ø 4,96 " +
        "cm (§4 h), área 19,32 cm²: 70,31 × 19,32 = 1358,5 kgf = 13,32 " +
        "kN. Ajustar se o pistão do equipamento tiver outra área. " +
        "Equivalente AASHTO T193 (3000 lbf, pistão de 3 pol²), mantida " +
        "como referência.",
    },
    {
      name: "cbr_carga_padrao_508",
      label: "Carga padrão CBR 5.08mm (kN)",
      tipo: "number",
      required: true,
      default: 19.98,
      min: 1,
      max: 100,
      decimals: 2,
      tooltip:
        "DNIT 172/2016-ME Tabela 3: pressão padrão a 5,08 mm (0,2\") = " +
        "105,46 kgf/cm². Pistão de Ø 4,96 cm (§4 h), área 19,32 cm²: " +
        "105,46 × 19,32 = 2037,7 kgf = 19,98 kN. O ISC adotado é o MAIOR " +
        "entre as penetrações de 0,1\" e 0,2\" (DNIT 172/2016-ME §7.3). " +
        "Equivalente AASHTO T193 (4500 lbf), mantida como referência.",
    },
  ],

  // --------------------------------------------------------------------------
  // RESULTADO_BRUTO (62 inputs)
  // --------------------------------------------------------------------------

  resultado_bruto: [
    // --- Aba 1: Compactação — 5 pontos Proctor (T-187: P'h do molde ≠ cápsula de umidade) ---
    {
      name: "comp_solo_umido_p1",
      label: "Cápsula 1 — solo úmido, ponto 1 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: massa do solo úmido da cápsula 1, ao 0,01 g.",
    },
    {
      name: "comp_solo_umido_p2",
      label: "Cápsula 1 — solo úmido, ponto 2 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: massa do solo úmido da cápsula 1, ao 0,01 g.",
    },
    {
      name: "comp_solo_umido_p3",
      label: "Cápsula 1 — solo úmido, ponto 3 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: massa do solo úmido da cápsula 1, ao 0,01 g.",
    },
    {
      name: "comp_solo_umido_p4",
      label: "Cápsula 1 — solo úmido, ponto 4 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: massa do solo úmido da cápsula 1, ao 0,01 g.",
    },
    {
      name: "comp_solo_umido_p5",
      label: "Cápsula 1 — solo úmido, ponto 5 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: massa do solo úmido da cápsula 1, ao 0,01 g.",
    },
    {
      name: "comp_solo_seco_p1",
      label: "Cápsula 1 — solo seco, ponto 1 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "Cápsula 1: solo seco em estufa a 110 °C ± 5 °C até constância " +
        "de massa, ao 0,01 g (DNIT 164/2013-ME §3 g, §5.1).",
    },
    {
      name: "comp_solo_seco_p2",
      label: "Cápsula 1 — solo seco, ponto 2 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "Cápsula 1: solo seco em estufa a 110 °C ± 5 °C até constância " +
        "de massa, ao 0,01 g (DNIT 164/2013-ME §3 g, §5.1).",
    },
    {
      name: "comp_solo_seco_p3",
      label: "Cápsula 1 — solo seco, ponto 3 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "Cápsula 1: solo seco em estufa a 110 °C ± 5 °C até constância " +
        "de massa, ao 0,01 g (DNIT 164/2013-ME §3 g, §5.1).",
    },
    {
      name: "comp_solo_seco_p4",
      label: "Cápsula 1 — solo seco, ponto 4 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "Cápsula 1: solo seco em estufa a 110 °C ± 5 °C até constância " +
        "de massa, ao 0,01 g (DNIT 164/2013-ME §3 g, §5.1).",
    },
    {
      name: "comp_solo_seco_p5",
      label: "Cápsula 1 — solo seco, ponto 5 (g)",
      tipo: "number",
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "Cápsula 1: solo seco em estufa a 110 °C ± 5 °C até constância " +
        "de massa, ao 0,01 g (DNIT 164/2013-ME §3 g, §5.1).",
    },
    {
      name: "comp_capsula2_umido_p1",
      label: "Cápsula 2 — solo úmido, ponto 1 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula (siltosos/argilosos); a umidade é a média. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_capsula2_umido_p2",
      label: "Cápsula 2 — solo úmido, ponto 2 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula (siltosos/argilosos); a umidade é a média. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_capsula2_umido_p3",
      label: "Cápsula 2 — solo úmido, ponto 3 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula (siltosos/argilosos); a umidade é a média. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_capsula2_umido_p4",
      label: "Cápsula 2 — solo úmido, ponto 4 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula (siltosos/argilosos); a umidade é a média. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_capsula2_umido_p5",
      label: "Cápsula 2 — solo úmido, ponto 5 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula (siltosos/argilosos); a umidade é a média. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_capsula2_seco_p1",
      label: "Cápsula 2 — solo seco, ponto 1 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula seca em estufa a 110 °C ± 5 °C. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_capsula2_seco_p2",
      label: "Cápsula 2 — solo seco, ponto 2 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula seca em estufa a 110 °C ± 5 °C. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_capsula2_seco_p3",
      label: "Cápsula 2 — solo seco, ponto 3 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula seca em estufa a 110 °C ± 5 °C. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_capsula2_seco_p4",
      label: "Cápsula 2 — solo seco, ponto 4 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula seca em estufa a 110 °C ± 5 °C. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_capsula2_seco_p5",
      label: "Cápsula 2 — solo seco, ponto 5 (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 10000,
      decimals: 2,
      tooltip:
        "DNIT 164/2013-ME §5.1: 2ª cápsula seca em estufa a 110 °C ± 5 °C. Vazia: só a cápsula 1.",
    },
    {
      name: "comp_massa_compactada_p1",
      label: "P'h — solo úmido compactado no molde, ponto 1 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip:
        "DNIT 164/2013-ME §5.3: massa do molde cheio e rasado menos a tara do molde",
    },
    {
      name: "comp_massa_compactada_p2",
      label: "P'h — solo úmido compactado no molde, ponto 2 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip:
        "DNIT 164/2013-ME §5.3: massa do molde cheio e rasado menos a tara do molde",
    },
    {
      name: "comp_massa_compactada_p3",
      label: "P'h — solo úmido compactado no molde, ponto 3 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip:
        "DNIT 164/2013-ME §5.3: massa do molde cheio e rasado menos a tara do molde",
    },
    {
      name: "comp_massa_compactada_p4",
      label: "P'h — solo úmido compactado no molde, ponto 4 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip:
        "DNIT 164/2013-ME §5.3: massa do molde cheio e rasado menos a tara do molde",
    },
    {
      name: "comp_massa_compactada_p5",
      label: "P'h — solo úmido compactado no molde, ponto 5 (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 0,
      tooltip:
        "DNIT 164/2013-ME §5.3: massa do molde cheio e rasado menos a tara do molde",
    },

    // --- Aba 2: ISC/CBR/Expansão — os 5 CPs da curva (p1..p5, DNIT 172/2016-ME §6.1.4) ---
    // T-187 (SPECS §Qualidade-Formulas-R3 §4): substitui os CPs A/B/C e o fator de correção.
    {
      name: "cbr_carga_p1_254",
      label: "Carga CBR P1 @2.54mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 1 da curva, a 2,54 mm; penetração a 1,27 mm/min, 2,54 mm " +
        "aos 2 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_p2_254",
      label: "Carga CBR P2 @2.54mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 2 da curva, a 2,54 mm; penetração a 1,27 mm/min, 2,54 mm " +
        "aos 2 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_p3_254",
      label: "Carga CBR P3 @2.54mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 3 da curva, a 2,54 mm; penetração a 1,27 mm/min, 2,54 mm " +
        "aos 2 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_p4_254",
      label: "Carga CBR P4 @2.54mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 4 da curva, a 2,54 mm; penetração a 1,27 mm/min, 2,54 mm " +
        "aos 2 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_p5_254",
      label: "Carga CBR P5 @2.54mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 5 da curva, a 2,54 mm; penetração a 1,27 mm/min, 2,54 mm " +
        "aos 2 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_p1_508",
      label: "Carga CBR P1 @5.08mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 1 da curva, a 5,08 mm; penetração a 1,27 mm/min, 5,08 mm " +
        "aos 4 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_p2_508",
      label: "Carga CBR P2 @5.08mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 2 da curva, a 5,08 mm; penetração a 1,27 mm/min, 5,08 mm " +
        "aos 4 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_p3_508",
      label: "Carga CBR P3 @5.08mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 3 da curva, a 5,08 mm; penetração a 1,27 mm/min, 5,08 mm " +
        "aos 4 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_p4_508",
      label: "Carga CBR P4 @5.08mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 4 da curva, a 5,08 mm; penetração a 1,27 mm/min, 5,08 mm " +
        "aos 4 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_p5_508",
      label: "Carga CBR P5 @5.08mm (kN)",
      tipo: "number",
      required: true,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "CP do ponto 5 da curva, a 5,08 mm; penetração a 1,27 mm/min, 5,08 mm " +
        "aos 4 min (DNIT 172/2016-ME §6.3, Tab. 1).",
    },
    {
      name: "cbr_carga_corr_p1_254",
      label: "Carga corrigida P1 @2.54mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "2,54 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_carga_corr_p2_254",
      label: "Carga corrigida P2 @2.54mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "2,54 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_carga_corr_p3_254",
      label: "Carga corrigida P3 @2.54mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "2,54 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_carga_corr_p4_254",
      label: "Carga corrigida P4 @2.54mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "2,54 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_carga_corr_p5_254",
      label: "Carga corrigida P5 @2.54mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "2,54 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_carga_corr_p1_508",
      label: "Carga corrigida P1 @5.08mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "5,08 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_carga_corr_p2_508",
      label: "Carga corrigida P2 @5.08mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "5,08 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_carga_corr_p3_508",
      label: "Carga corrigida P3 @5.08mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "5,08 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_carga_corr_p4_508",
      label: "Carga corrigida P4 @5.08mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "5,08 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_carga_corr_p5_508",
      label: "Carga corrigida P5 @5.08mm (kN)",
      tipo: "number",
      required: false,
      min: 0,
      max: 100,
      decimals: 2,
      tooltip:
        "Pressão corrigida pela tangente no ponto de inflexão — DNIT 172/2016-ME " +
        "§7.3, Anexo B Gráf. 1; vazio = usar a carga lida",
      tooltip_long:
        "Curva pressão × penetração com ponto de inflexão: traça-se a tangente " +
        "no ponto de inflexão, a origem desloca-se de c e a carga é lida em " +
        "5,08 mm + c (DNIT 172/2016-ME §7.3, Anexo B Gráfico 1). Informe a " +
        "carga lida na curva corrigida; vazio ou 0 usa a carga lida.",
    },
    {
      name: "cbr_massa_umida_p1",
      label: "Massa úmida P1 após 96h (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip:
        "Massa do CP do ponto 1 após 96 h de imersão e 15 min de escorrimento " +
        "(DNIT 172/2016-ME §6.2).",
    },
    {
      name: "cbr_massa_umida_p2",
      label: "Massa úmida P2 após 96h (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip:
        "Massa do CP do ponto 2 após 96 h de imersão e 15 min de escorrimento " +
        "(DNIT 172/2016-ME §6.2).",
    },
    {
      name: "cbr_massa_umida_p3",
      label: "Massa úmida P3 após 96h (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip:
        "Massa do CP do ponto 3 após 96 h de imersão e 15 min de escorrimento " +
        "(DNIT 172/2016-ME §6.2).",
    },
    {
      name: "cbr_massa_umida_p4",
      label: "Massa úmida P4 após 96h (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip:
        "Massa do CP do ponto 4 após 96 h de imersão e 15 min de escorrimento " +
        "(DNIT 172/2016-ME §6.2).",
    },
    {
      name: "cbr_massa_umida_p5",
      label: "Massa úmida P5 após 96h (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip:
        "Massa do CP do ponto 5 após 96 h de imersão e 15 min de escorrimento " +
        "(DNIT 172/2016-ME §6.2).",
    },
    {
      name: "exp_leitura_inicial_p1",
      label: "Expansão inicial P1 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 1 no início da imersão (DNIT " +
        "172/2016-ME §6.2).",
    },
    {
      name: "exp_leitura_inicial_p2",
      label: "Expansão inicial P2 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 2 no início da imersão (DNIT " +
        "172/2016-ME §6.2).",
    },
    {
      name: "exp_leitura_inicial_p3",
      label: "Expansão inicial P3 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 3 no início da imersão (DNIT " +
        "172/2016-ME §6.2).",
    },
    {
      name: "exp_leitura_inicial_p4",
      label: "Expansão inicial P4 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 4 no início da imersão (DNIT " +
        "172/2016-ME §6.2).",
    },
    {
      name: "exp_leitura_inicial_p5",
      label: "Expansão inicial P5 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 5 no início da imersão (DNIT " +
        "172/2016-ME §6.2).",
    },
    {
      name: "exp_leitura_final_p1",
      label: "Expansão final P1 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 1 após 96 h de imersão (DNIT " +
        "172/2016-ME §6.2 e §7.2).",
    },
    {
      name: "exp_leitura_final_p2",
      label: "Expansão final P2 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 2 após 96 h de imersão (DNIT " +
        "172/2016-ME §6.2 e §7.2).",
    },
    {
      name: "exp_leitura_final_p3",
      label: "Expansão final P3 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 3 após 96 h de imersão (DNIT " +
        "172/2016-ME §6.2 e §7.2).",
    },
    {
      name: "exp_leitura_final_p4",
      label: "Expansão final P4 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 4 após 96 h de imersão (DNIT " +
        "172/2016-ME §6.2 e §7.2).",
    },
    {
      name: "exp_leitura_final_p5",
      label: "Expansão final P5 (mm)",
      tipo: "number",
      required: true,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip:
        "Leitura do extensômetro no CP do ponto 5 após 96 h de imersão (DNIT " +
        "172/2016-ME §6.2 e §7.2).",
    },
    {
      name: "cbr_volume_cp",
      label: "Volume CP CBR (cm³)",
      tipo: "number",
      default: 2085,
      min: 100,
      max: 10000,
      decimals: 1,
      tooltip:
        "Volume do CP no molde da DNIT 172/2016-ME §4 a)-b): Ø 15,24 cm × " +
        "(17,78 − 6,35) cm ≈ 2085 cm³. Usar o volume aferido do molde. " +
        "2124 cm³ é o molde AASHTO T193.",
    },
    {
      name: "exp_altura_cp",
      label: "Altura CP CBR (mm)",
      tipo: "number",
      default: 114.3,
      min: 50,
      max: 200,
      decimals: 1,
      tooltip:
        "Altura inicial do CP = altura do molde − disco espaçador = " +
        "177,8 − 63,5 = 114,3 mm (DNIT 172/2016-ME §4 a)-b)); base da " +
        "expansão em % (§7.2).",
    },
  ],

  // --------------------------------------------------------------------------
  // FORMULAS (86 fórmulas)
  // --------------------------------------------------------------------------
  //
  // ORDEM IMPORTA: calcular() processa em ordem de declaração. Fórmula pode
  // referenciar output de fórmula anterior (chain). Cross-aba chain:
  //   comp_umidade_otima / comp_umidade_p* (Aba 1) → isc_final (Aba 2)

  formulas: [
    // ==========================================================================
    // ABA 1 — COMPACTAÇÃO (37 fórmulas)
    // ==========================================================================

    // --- #1-5 comp_agua_p{i} — massa de água por ponto (intermediário) ---
    {
      id: "comp_agua_p1",
      output: "comp_agua_p1",
      formula_tex: "m_{\\text{\\ agua}}^{(1)} = m_{\\text{\\ umido}}^{(1)} - m_{\\text{\\ seco}}^{(1)}",
      formula_expr: "comp_solo_umido_p1 - comp_solo_seco_p1",
      vars: [
        { campo: "comp_solo_umido_p1", descricao: "Massa solo úmido P1 (g)" },
        { campo: "comp_solo_seco_p1", descricao: "Massa solo seco P1 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Massa de água da determinação de umidade: Ph − Ps (DNIT 164/2013-ME " +
        "§7.1), com Ph e Ps da cápsula coletada conforme §5.1.",
    },
    {
      id: "comp_agua_p2",
      output: "comp_agua_p2",
      formula_tex: "m_{\\text{\\ agua}}^{(2)} = m_{\\text{\\ umido}}^{(2)} - m_{\\text{\\ seco}}^{(2)}",
      formula_expr: "comp_solo_umido_p2 - comp_solo_seco_p2",
      vars: [
        { campo: "comp_solo_umido_p2", descricao: "Massa solo úmido P2 (g)" },
        { campo: "comp_solo_seco_p2", descricao: "Massa solo seco P2 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Massa de água da determinação de umidade: Ph − Ps (DNIT 164/2013-ME " +
        "§7.1), com Ph e Ps da cápsula coletada conforme §5.1.",
    },
    {
      id: "comp_agua_p3",
      output: "comp_agua_p3",
      formula_tex: "m_{\\text{\\ agua}}^{(3)} = m_{\\text{\\ umido}}^{(3)} - m_{\\text{\\ seco}}^{(3)}",
      formula_expr: "comp_solo_umido_p3 - comp_solo_seco_p3",
      vars: [
        { campo: "comp_solo_umido_p3", descricao: "Massa solo úmido P3 (g)" },
        { campo: "comp_solo_seco_p3", descricao: "Massa solo seco P3 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Massa de água da determinação de umidade: Ph − Ps (DNIT 164/2013-ME " +
        "§7.1), com Ph e Ps da cápsula coletada conforme §5.1.",
    },
    {
      id: "comp_agua_p4",
      output: "comp_agua_p4",
      formula_tex: "m_{\\text{\\ agua}}^{(4)} = m_{\\text{\\ umido}}^{(4)} - m_{\\text{\\ seco}}^{(4)}",
      formula_expr: "comp_solo_umido_p4 - comp_solo_seco_p4",
      vars: [
        { campo: "comp_solo_umido_p4", descricao: "Massa solo úmido P4 (g)" },
        { campo: "comp_solo_seco_p4", descricao: "Massa solo seco P4 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Massa de água da determinação de umidade: Ph − Ps (DNIT 164/2013-ME " +
        "§7.1), com Ph e Ps da cápsula coletada conforme §5.1.",
    },
    {
      id: "comp_agua_p5",
      output: "comp_agua_p5",
      formula_tex: "m_{\\text{\\ agua}}^{(5)} = m_{\\text{\\ umido}}^{(5)} - m_{\\text{\\ seco}}^{(5)}",
      formula_expr: "comp_solo_umido_p5 - comp_solo_seco_p5",
      vars: [
        { campo: "comp_solo_umido_p5", descricao: "Massa solo úmido P5 (g)" },
        { campo: "comp_solo_seco_p5", descricao: "Massa solo seco P5 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Massa de água da determinação de umidade: Ph − Ps (DNIT 164/2013-ME " +
        "§7.1), com Ph e Ps da cápsula coletada conforme §5.1.",
    },

    // --- #6-10 comp_umidade_p{i} — umidade percentual por ponto ---
    {
      id: "comp_umidade_p1",
      output: "comp_umidade_p1",
      formula_tex: "w^{(1)} = \\frac{1}{n}\\sum_{c} \\frac{m_{\\text{\\ agua}}^{(1,c)}}{m_{\\text{\\ seco}}^{(1,c)}} \\times 100",
      formula_expr:
        "sum(comp_capsula2_seco_p1) > 0 ? avg(comp_agua_p1 / comp_solo_seco_p1 * 100, (comp_capsula2_umido_p1 - comp_capsula2_seco_p1) / comp_capsula2_seco_p1 * 100) : comp_agua_p1 / comp_solo_seco_p1 * 100",
      vars: [
        { campo: "comp_agua_p1", descricao: "Massa de água da cápsula 1, P1 (g)" },
        { campo: "comp_solo_seco_p1", descricao: "Massa solo seco da cápsula 1, P1 (g)" },
        { campo: "comp_capsula2_umido_p1", descricao: "Massa solo úmido da cápsula 2, P1 (g)" },
        { campo: "comp_capsula2_seco_p1", descricao: "Massa solo seco da cápsula 2, P1 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Teor de umidade h = (Ph − Ps)/Ps × 100 (DNIT 164/2013-ME §7.1). A " +
        "norma pede duas cápsulas para solos siltosos ou argilosos (vale a " +
        "média) e uma para arenosos ou pedregulhosos (§5.1): com a cápsula 2 " +
        "preenchida, h é a média das duas; vazia, vale só a cápsula 1. A " +
        "guarda sum(...) > 0 evita que cápsula 2 ausente (null) anule a " +
        "umidade. Corrigido em 2026-10 (T-187) — antes: comp_agua_p1 / " +
        "comp_solo_seco_p1 * 100 (uma cápsula por ponto).",
    },
    {
      id: "comp_umidade_p2",
      output: "comp_umidade_p2",
      formula_tex: "w^{(2)} = \\frac{1}{n}\\sum_{c} \\frac{m_{\\text{\\ agua}}^{(2,c)}}{m_{\\text{\\ seco}}^{(2,c)}} \\times 100",
      formula_expr:
        "sum(comp_capsula2_seco_p2) > 0 ? avg(comp_agua_p2 / comp_solo_seco_p2 * 100, (comp_capsula2_umido_p2 - comp_capsula2_seco_p2) / comp_capsula2_seco_p2 * 100) : comp_agua_p2 / comp_solo_seco_p2 * 100",
      vars: [
        { campo: "comp_agua_p2", descricao: "Massa de água da cápsula 1, P2 (g)" },
        { campo: "comp_solo_seco_p2", descricao: "Massa solo seco da cápsula 1, P2 (g)" },
        { campo: "comp_capsula2_umido_p2", descricao: "Massa solo úmido da cápsula 2, P2 (g)" },
        { campo: "comp_capsula2_seco_p2", descricao: "Massa solo seco da cápsula 2, P2 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Teor de umidade h = (Ph − Ps)/Ps × 100 (DNIT 164/2013-ME §7.1). A " +
        "norma pede duas cápsulas para solos siltosos ou argilosos (vale a " +
        "média) e uma para arenosos ou pedregulhosos (§5.1): com a cápsula 2 " +
        "preenchida, h é a média das duas; vazia, vale só a cápsula 1. A " +
        "guarda sum(...) > 0 evita que cápsula 2 ausente (null) anule a " +
        "umidade. Corrigido em 2026-10 (T-187) — antes: comp_agua_p2 / " +
        "comp_solo_seco_p2 * 100 (uma cápsula por ponto).",
    },
    {
      id: "comp_umidade_p3",
      output: "comp_umidade_p3",
      formula_tex: "w^{(3)} = \\frac{1}{n}\\sum_{c} \\frac{m_{\\text{\\ agua}}^{(3,c)}}{m_{\\text{\\ seco}}^{(3,c)}} \\times 100",
      formula_expr:
        "sum(comp_capsula2_seco_p3) > 0 ? avg(comp_agua_p3 / comp_solo_seco_p3 * 100, (comp_capsula2_umido_p3 - comp_capsula2_seco_p3) / comp_capsula2_seco_p3 * 100) : comp_agua_p3 / comp_solo_seco_p3 * 100",
      vars: [
        { campo: "comp_agua_p3", descricao: "Massa de água da cápsula 1, P3 (g)" },
        { campo: "comp_solo_seco_p3", descricao: "Massa solo seco da cápsula 1, P3 (g)" },
        { campo: "comp_capsula2_umido_p3", descricao: "Massa solo úmido da cápsula 2, P3 (g)" },
        { campo: "comp_capsula2_seco_p3", descricao: "Massa solo seco da cápsula 2, P3 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Teor de umidade h = (Ph − Ps)/Ps × 100 (DNIT 164/2013-ME §7.1). A " +
        "norma pede duas cápsulas para solos siltosos ou argilosos (vale a " +
        "média) e uma para arenosos ou pedregulhosos (§5.1): com a cápsula 2 " +
        "preenchida, h é a média das duas; vazia, vale só a cápsula 1. A " +
        "guarda sum(...) > 0 evita que cápsula 2 ausente (null) anule a " +
        "umidade. Corrigido em 2026-10 (T-187) — antes: comp_agua_p3 / " +
        "comp_solo_seco_p3 * 100 (uma cápsula por ponto).",
    },
    {
      id: "comp_umidade_p4",
      output: "comp_umidade_p4",
      formula_tex: "w^{(4)} = \\frac{1}{n}\\sum_{c} \\frac{m_{\\text{\\ agua}}^{(4,c)}}{m_{\\text{\\ seco}}^{(4,c)}} \\times 100",
      formula_expr:
        "sum(comp_capsula2_seco_p4) > 0 ? avg(comp_agua_p4 / comp_solo_seco_p4 * 100, (comp_capsula2_umido_p4 - comp_capsula2_seco_p4) / comp_capsula2_seco_p4 * 100) : comp_agua_p4 / comp_solo_seco_p4 * 100",
      vars: [
        { campo: "comp_agua_p4", descricao: "Massa de água da cápsula 1, P4 (g)" },
        { campo: "comp_solo_seco_p4", descricao: "Massa solo seco da cápsula 1, P4 (g)" },
        { campo: "comp_capsula2_umido_p4", descricao: "Massa solo úmido da cápsula 2, P4 (g)" },
        { campo: "comp_capsula2_seco_p4", descricao: "Massa solo seco da cápsula 2, P4 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Teor de umidade h = (Ph − Ps)/Ps × 100 (DNIT 164/2013-ME §7.1). A " +
        "norma pede duas cápsulas para solos siltosos ou argilosos (vale a " +
        "média) e uma para arenosos ou pedregulhosos (§5.1): com a cápsula 2 " +
        "preenchida, h é a média das duas; vazia, vale só a cápsula 1. A " +
        "guarda sum(...) > 0 evita que cápsula 2 ausente (null) anule a " +
        "umidade. Corrigido em 2026-10 (T-187) — antes: comp_agua_p4 / " +
        "comp_solo_seco_p4 * 100 (uma cápsula por ponto).",
    },
    {
      id: "comp_umidade_p5",
      output: "comp_umidade_p5",
      formula_tex: "w^{(5)} = \\frac{1}{n}\\sum_{c} \\frac{m_{\\text{\\ agua}}^{(5,c)}}{m_{\\text{\\ seco}}^{(5,c)}} \\times 100",
      formula_expr:
        "sum(comp_capsula2_seco_p5) > 0 ? avg(comp_agua_p5 / comp_solo_seco_p5 * 100, (comp_capsula2_umido_p5 - comp_capsula2_seco_p5) / comp_capsula2_seco_p5 * 100) : comp_agua_p5 / comp_solo_seco_p5 * 100",
      vars: [
        { campo: "comp_agua_p5", descricao: "Massa de água da cápsula 1, P5 (g)" },
        { campo: "comp_solo_seco_p5", descricao: "Massa solo seco da cápsula 1, P5 (g)" },
        { campo: "comp_capsula2_umido_p5", descricao: "Massa solo úmido da cápsula 2, P5 (g)" },
        { campo: "comp_capsula2_seco_p5", descricao: "Massa solo seco da cápsula 2, P5 (g)" },
      ],
      norma: "DNIT 164/2013-ME §7.1",
      nota:
        "Teor de umidade h = (Ph − Ps)/Ps × 100 (DNIT 164/2013-ME §7.1). A " +
        "norma pede duas cápsulas para solos siltosos ou argilosos (vale a " +
        "média) e uma para arenosos ou pedregulhosos (§5.1): com a cápsula 2 " +
        "preenchida, h é a média das duas; vazia, vale só a cápsula 1. A " +
        "guarda sum(...) > 0 evita que cápsula 2 ausente (null) anule a " +
        "umidade. Corrigido em 2026-10 (T-187) — antes: comp_agua_p5 / " +
        "comp_solo_seco_p5 * 100 (uma cápsula por ponto).",
    },

    // --- #11-15 comp_densidade_umida_p{i} — densidade úmida por ponto ---
    {
      id: "comp_densidade_umida_p1",
      output: "comp_densidade_umida_p1",
      formula_tex: "\\rho_{\\text{\\ umida}}^{(1)} = \\frac{P'_h{}^{(1)}}{V_{\\text{\\ cil}}}",
      formula_expr: "comp_massa_compactada_p1 / volume_cilindro",
      vars: [
        { campo: "comp_massa_compactada_p1", descricao: "P'h — solo úmido compactado no molde, P1 (g)" },
        { campo: "volume_cilindro", descricao: "Volume do cilindro (cm³)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 a)",
      nota:
        "ρh = P'h/V (DNIT 164/2013-ME §7.2 a), V = capacidade do molde com " +
        "disco espaçador; P'h = massa do solo úmido compactado no molde, " +
        "rasado, menos o molde (§5.3), distinta da massa da cápsula usada na " +
        "umidade (§5.1, §7.1). Corrigido em 2026-10 (T-187) — antes: " +
        "comp_solo_umido_pN / volume_cilindro (massa da cápsula no lugar de P'h).",
    },
    {
      id: "comp_densidade_umida_p2",
      output: "comp_densidade_umida_p2",
      formula_tex: "\\rho_{\\text{\\ umida}}^{(2)} = \\frac{P'_h{}^{(2)}}{V_{\\text{\\ cil}}}",
      formula_expr: "comp_massa_compactada_p2 / volume_cilindro",
      vars: [
        { campo: "comp_massa_compactada_p2", descricao: "P'h — solo úmido compactado no molde, P2 (g)" },
        { campo: "volume_cilindro", descricao: "Volume do cilindro (cm³)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 a)",
      nota:
        "ρh = P'h/V (DNIT 164/2013-ME §7.2 a), V = capacidade do molde com " +
        "disco espaçador; P'h = massa do solo úmido compactado no molde, " +
        "rasado, menos o molde (§5.3), distinta da massa da cápsula usada na " +
        "umidade (§5.1, §7.1). Corrigido em 2026-10 (T-187) — antes: " +
        "comp_solo_umido_pN / volume_cilindro (massa da cápsula no lugar de P'h).",
    },
    {
      id: "comp_densidade_umida_p3",
      output: "comp_densidade_umida_p3",
      formula_tex: "\\rho_{\\text{\\ umida}}^{(3)} = \\frac{P'_h{}^{(3)}}{V_{\\text{\\ cil}}}",
      formula_expr: "comp_massa_compactada_p3 / volume_cilindro",
      vars: [
        { campo: "comp_massa_compactada_p3", descricao: "P'h — solo úmido compactado no molde, P3 (g)" },
        { campo: "volume_cilindro", descricao: "Volume do cilindro (cm³)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 a)",
      nota:
        "ρh = P'h/V (DNIT 164/2013-ME §7.2 a), V = capacidade do molde com " +
        "disco espaçador; P'h = massa do solo úmido compactado no molde, " +
        "rasado, menos o molde (§5.3), distinta da massa da cápsula usada na " +
        "umidade (§5.1, §7.1). Corrigido em 2026-10 (T-187) — antes: " +
        "comp_solo_umido_pN / volume_cilindro (massa da cápsula no lugar de P'h).",
    },
    {
      id: "comp_densidade_umida_p4",
      output: "comp_densidade_umida_p4",
      formula_tex: "\\rho_{\\text{\\ umida}}^{(4)} = \\frac{P'_h{}^{(4)}}{V_{\\text{\\ cil}}}",
      formula_expr: "comp_massa_compactada_p4 / volume_cilindro",
      vars: [
        { campo: "comp_massa_compactada_p4", descricao: "P'h — solo úmido compactado no molde, P4 (g)" },
        { campo: "volume_cilindro", descricao: "Volume do cilindro (cm³)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 a)",
      nota:
        "ρh = P'h/V (DNIT 164/2013-ME §7.2 a), V = capacidade do molde com " +
        "disco espaçador; P'h = massa do solo úmido compactado no molde, " +
        "rasado, menos o molde (§5.3), distinta da massa da cápsula usada na " +
        "umidade (§5.1, §7.1). Corrigido em 2026-10 (T-187) — antes: " +
        "comp_solo_umido_pN / volume_cilindro (massa da cápsula no lugar de P'h).",
    },
    {
      id: "comp_densidade_umida_p5",
      output: "comp_densidade_umida_p5",
      formula_tex: "\\rho_{\\text{\\ umida}}^{(5)} = \\frac{P'_h{}^{(5)}}{V_{\\text{\\ cil}}}",
      formula_expr: "comp_massa_compactada_p5 / volume_cilindro",
      vars: [
        { campo: "comp_massa_compactada_p5", descricao: "P'h — solo úmido compactado no molde, P5 (g)" },
        { campo: "volume_cilindro", descricao: "Volume do cilindro (cm³)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 a)",
      nota:
        "ρh = P'h/V (DNIT 164/2013-ME §7.2 a), V = capacidade do molde com " +
        "disco espaçador; P'h = massa do solo úmido compactado no molde, " +
        "rasado, menos o molde (§5.3), distinta da massa da cápsula usada na " +
        "umidade (§5.1, §7.1). Corrigido em 2026-10 (T-187) — antes: " +
        "comp_solo_umido_pN / volume_cilindro (massa da cápsula no lugar de P'h).",
    },

    // --- #16-20 comp_densidade_seca_p{i} — densidade seca por ponto ---
    {
      id: "comp_densidade_seca_p1",
      output: "comp_densidade_seca_p1",
      formula_tex: "\\rho_{\\text{\\ seca}}^{(1)} = \\frac{\\rho_{\\text{\\ umida}}^{(1)}}{1 + w^{(1)}/100}",
      formula_expr: "comp_densidade_umida_p1 / (1 + comp_umidade_p1 / 100)",
      vars: [
        { campo: "comp_densidade_umida_p1", descricao: "Densidade úmida P1 (g/cm³)" },
        { campo: "comp_umidade_p1", descricao: "Umidade P1 (%)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 b)",
      nota:
        "ρs = ρh × 100/(100 + h) (DNIT 164/2013-ME §7.2 b); a expressão usa " +
        "a forma equivalente ρh/(1 + h/100). Equivalente AASHTO T99, mantida " +
        "como referência.",
    },
    {
      id: "comp_densidade_seca_p2",
      output: "comp_densidade_seca_p2",
      formula_tex: "\\rho_{\\text{\\ seca}}^{(2)} = \\frac{\\rho_{\\text{\\ umida}}^{(2)}}{1 + w^{(2)}/100}",
      formula_expr: "comp_densidade_umida_p2 / (1 + comp_umidade_p2 / 100)",
      vars: [
        { campo: "comp_densidade_umida_p2", descricao: "Densidade úmida P2 (g/cm³)" },
        { campo: "comp_umidade_p2", descricao: "Umidade P2 (%)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 b)",
      nota:
        "ρs = ρh × 100/(100 + h) (DNIT 164/2013-ME §7.2 b); a expressão usa " +
        "a forma equivalente ρh/(1 + h/100). Equivalente AASHTO T99, mantida " +
        "como referência.",
    },
    {
      id: "comp_densidade_seca_p3",
      output: "comp_densidade_seca_p3",
      formula_tex: "\\rho_{\\text{\\ seca}}^{(3)} = \\frac{\\rho_{\\text{\\ umida}}^{(3)}}{1 + w^{(3)}/100}",
      formula_expr: "comp_densidade_umida_p3 / (1 + comp_umidade_p3 / 100)",
      vars: [
        { campo: "comp_densidade_umida_p3", descricao: "Densidade úmida P3 (g/cm³)" },
        { campo: "comp_umidade_p3", descricao: "Umidade P3 (%)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 b)",
      nota:
        "ρs = ρh × 100/(100 + h) (DNIT 164/2013-ME §7.2 b); a expressão usa " +
        "a forma equivalente ρh/(1 + h/100). Equivalente AASHTO T99, mantida " +
        "como referência.",
    },
    {
      id: "comp_densidade_seca_p4",
      output: "comp_densidade_seca_p4",
      formula_tex: "\\rho_{\\text{\\ seca}}^{(4)} = \\frac{\\rho_{\\text{\\ umida}}^{(4)}}{1 + w^{(4)}/100}",
      formula_expr: "comp_densidade_umida_p4 / (1 + comp_umidade_p4 / 100)",
      vars: [
        { campo: "comp_densidade_umida_p4", descricao: "Densidade úmida P4 (g/cm³)" },
        { campo: "comp_umidade_p4", descricao: "Umidade P4 (%)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 b)",
      nota:
        "ρs = ρh × 100/(100 + h) (DNIT 164/2013-ME §7.2 b); a expressão usa " +
        "a forma equivalente ρh/(1 + h/100). Equivalente AASHTO T99, mantida " +
        "como referência.",
    },
    {
      id: "comp_densidade_seca_p5",
      output: "comp_densidade_seca_p5",
      formula_tex: "\\rho_{\\text{\\ seca}}^{(5)} = \\frac{\\rho_{\\text{\\ umida}}^{(5)}}{1 + w^{(5)}/100}",
      formula_expr: "comp_densidade_umida_p5 / (1 + comp_umidade_p5 / 100)",
      vars: [
        { campo: "comp_densidade_umida_p5", descricao: "Densidade úmida P5 (g/cm³)" },
        { campo: "comp_umidade_p5", descricao: "Umidade P5 (%)" },
      ],
      norma: "DNIT 164/2013-ME §7.2 b)",
      nota:
        "ρs = ρh × 100/(100 + h) (DNIT 164/2013-ME §7.2 b); a expressão usa " +
        "a forma equivalente ρh/(1 + h/100). Equivalente AASHTO T99, mantida " +
        "como referência.",
    },

    // --- #21-25 comp_umidade estatísticas (5) ---
    {
      id: "comp_umidade_media",
      output: "comp_umidade_media",
      formula_tex: "\\bar{w} = \\frac{1}{5}\\sum_{i=1}^{5} w^{(i)}",
      formula_expr: "avg(comp_umidade_p1, comp_umidade_p2, comp_umidade_p3, comp_umidade_p4, comp_umidade_p5)",
      vars: [
        { campo: "comp_umidade_p1..p5", descricao: "Umidades dos 5 pontos (%)" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "comp_umidade_min",
      output: "comp_umidade_min",
      formula_tex: "w_{\\min} = \\min_i w^{(i)}",
      formula_expr: "min(comp_umidade_p1, comp_umidade_p2, comp_umidade_p3, comp_umidade_p4, comp_umidade_p5)",
      vars: [{ campo: "comp_umidade_p1..p5", descricao: "Umidades dos 5 pontos (%)" }],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "comp_umidade_max",
      output: "comp_umidade_max",
      formula_tex: "w_{\\max} = \\max_i w^{(i)}",
      formula_expr: "max(comp_umidade_p1, comp_umidade_p2, comp_umidade_p3, comp_umidade_p4, comp_umidade_p5)",
      vars: [{ campo: "comp_umidade_p1..p5", descricao: "Umidades dos 5 pontos (%)" }],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "comp_umidade_range",
      output: "comp_umidade_range",
      formula_tex: "\\Delta w = w_{\\max} - w_{\\min}",
      formula_expr: "comp_umidade_max - comp_umidade_min",
      vars: [
        { campo: "comp_umidade_max", descricao: "Umidade máxima (%)" },
        { campo: "comp_umidade_min", descricao: "Umidade mínima (%)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota:
        "Amplitude das umidades dos pontos. A DNIT 164/2013-ME exige teores " +
        "crescentes e no mínimo cinco pontos (§5.4), sem fixar amplitude.",
    },
    {
      id: "comp_umidade_stddev",
      output: "comp_umidade_stddev",
      formula_tex: "\\sigma_w = \\text{stddev}(w^{(1..5)})",
      formula_expr: "stddev_sample(comp_umidade_p1, comp_umidade_p2, comp_umidade_p3, comp_umidade_p4, comp_umidade_p5)",
      vars: [{ campo: "comp_umidade_p1..p5", descricao: "Umidades dos 5 pontos (%)" }],
      norma: "estatística descritiva (não normativa)",
    },

    // --- #26-30 comp_densidade_seca estatísticas (5) ---
    {
      id: "comp_densidade_seca_media",
      output: "comp_densidade_seca_media",
      formula_tex: "\\bar{\\rho}_{\\text{\\ seca}} = \\frac{1}{5}\\sum_{i=1}^{5} \\rho_{\\text{\\ seca}}^{(i)}",
      formula_expr: "avg(comp_densidade_seca_p1, comp_densidade_seca_p2, comp_densidade_seca_p3, comp_densidade_seca_p4, comp_densidade_seca_p5)",
      vars: [{ campo: "comp_densidade_seca_p1..p5", descricao: "Densidades secas dos 5 pontos (g/cm³)" }],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "comp_densidade_seca_min",
      output: "comp_densidade_seca_min",
      formula_tex: "\\rho_{\\text{\\ seca},\\min} = \\min_i \\rho_{\\text{\\ seca}}^{(i)}",
      formula_expr: "min(comp_densidade_seca_p1, comp_densidade_seca_p2, comp_densidade_seca_p3, comp_densidade_seca_p4, comp_densidade_seca_p5)",
      vars: [{ campo: "comp_densidade_seca_p1..p5", descricao: "Densidades secas dos 5 pontos (g/cm³)" }],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "comp_densidade_seca_max",
      output: "comp_densidade_seca_max",
      formula_tex: "\\rho_{\\text{\\ seca},\\max} = \\max_i \\rho_{\\text{\\ seca}}^{(i)}",
      formula_expr: "max(comp_densidade_seca_p1, comp_densidade_seca_p2, comp_densidade_seca_p3, comp_densidade_seca_p4, comp_densidade_seca_p5)",
      vars: [{ campo: "comp_densidade_seca_p1..p5", descricao: "Densidades secas dos 5 pontos (g/cm³)" }],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "comp_densidade_seca_range",
      output: "comp_densidade_seca_range",
      formula_tex: "\\Delta \\rho_{\\text{\\ seca}} = \\rho_{\\text{\\ seca},\\max} - \\rho_{\\text{\\ seca},\\min}",
      formula_expr: "comp_densidade_seca_max - comp_densidade_seca_min",
      vars: [
        { campo: "comp_densidade_seca_max", descricao: "Densidade seca máxima (g/cm³)" },
        { campo: "comp_densidade_seca_min", descricao: "Densidade seca mínima (g/cm³)" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "comp_densidade_seca_stddev",
      output: "comp_densidade_seca_stddev",
      formula_tex: "\\sigma_{\\rho_{\\text{\\ seca}}} = \\text{stddev}(\\rho_{\\text{\\ seca}}^{(1..5)})",
      formula_expr: "stddev_sample(comp_densidade_seca_p1, comp_densidade_seca_p2, comp_densidade_seca_p3, comp_densidade_seca_p4, comp_densidade_seca_p5)",
      vars: [{ campo: "comp_densidade_seca_p1..p5", descricao: "Densidades secas dos 5 pontos (g/cm³)" }],
      norma: "estatística descritiva (não normativa)",
    },

    // --- #31-36 curva/ótimo (6 fórmulas, várias DEDUZIDAS) ---
    {
      id: "comp_densidade_otima",
      output: "comp_densidade_otima",
      formula_tex: "\\rho_{\\text{\\ ótima}} = \\max_i \\rho_{\\text{\\ seca}}^{(i)}",
      formula_expr: "max(comp_densidade_seca_p1, comp_densidade_seca_p2, comp_densidade_seca_p3, comp_densidade_seca_p4, comp_densidade_seca_p5)",
      vars: [{ campo: "comp_densidade_seca_p1..p5", descricao: "Densidades secas dos 5 pontos (g/cm³)" }],
      norma: "DNIT 164/2013-ME §8.2 · DNIT 172/2016-ME §8.1",
      nota:
        "DNIT 164/2013-ME §8.2: 'A massa específica aparente máxima do solo " +
        "seco é determinada pela ORDENADA MÁXIMA da curva de compactação' " +
        "(mesma redação em DNIT 172/2016-ME §8.1). A norma não prescreve " +
        "regressão parabólica — exige o máximo da curva traçada a partir " +
        "dos ≥5 pontos (§5.4). Aqui o máximo é tomado sobre os 5 pontos " +
        "experimentais; para curvas bem distribuídas o resultado coincide " +
        "com o traçado gráfico, e nunca superestima o pico.",
    },
    {
      id: "comp_umidade_otima",
      output: "comp_umidade_otima",
      formula_tex: "w_{\\text{\\ ótima}} = w^{(i)},\\ i = \\arg\\max_i \\rho_{\\text{\\ seca}}^{(i)}",
      formula_expr:
        "comp_densidade_seca_p3 == comp_densidade_otima ? comp_umidade_p3 : (comp_densidade_seca_p4 == comp_densidade_otima ? comp_umidade_p4 : (comp_densidade_seca_p2 == comp_densidade_otima ? comp_umidade_p2 : (comp_densidade_seca_p5 == comp_densidade_otima ? comp_umidade_p5 : comp_umidade_p1)))",
      vars: [
        { campo: "comp_umidade_p1..p5", descricao: "Umidades dos 5 pontos (%)" },
        { campo: "comp_densidade_seca_p1..p5", descricao: "Densidades secas dos 5 pontos (g/cm³)" },
        { campo: "comp_densidade_otima", descricao: "Densidade seca máxima (#31)" },
      ],
      norma: "DNIT 164/2013-ME §8.3 · DNIT 172/2016-ME §8.1",
      nota:
        "DNIT 164/2013-ME §8.3: umidade ótima é o 'valor da ABSCISSA " +
        "CORRESPONDENTE, na curva de compactação, ao PONTO da massa " +
        "específica aparente máxima do solo seco'. CORRIGIDO em 2026-08-29: " +
        "a versão anterior devolvia sempre `comp_umidade_p3` (assumindo que " +
        "o ponto 3 seria o centro da curva), o que dava a umidade errada " +
        "sempre que o pico caía em outro ponto. Agora seleciona a umidade do " +
        "ponto que atingiu `comp_densidade_otima`, na mesma ordem de " +
        "precedência de `comp_ponto_otimo_idx` (p3, p4, p2, p5, senão p1).",
    },
    {
      id: "comp_delta_densidade_otima",
      output: "comp_delta_densidade_otima",
      formula_tex: "\\Delta\\rho_{\\text{\\ ótima}} = \\rho_{\\text{\\ ótima}} - \\bar{\\rho}_{\\text{\\ seca}}",
      formula_expr: "comp_densidade_otima - comp_densidade_seca_media",
      vars: [
        { campo: "comp_densidade_otima", descricao: "Densidade ótima (g/cm³)" },
        { campo: "comp_densidade_seca_media", descricao: "Densidade seca média (g/cm³)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota:
        "Diferença entre a ρs máxima e a média das ρs dos pontos. Não " +
        "definida em norma; não é gate.",
    },
    {
      id: "comp_ponto_otimo_idx",
      output: "comp_ponto_otimo_idx",
      formula_tex: "i_{\\text{\\ ótimo}} = \\arg\\max_i \\rho_{\\text{\\ seca}}^{(i)}",
      formula_expr:
        "comp_densidade_seca_p3 == comp_densidade_otima ? 3 : (comp_densidade_seca_p4 == comp_densidade_otima ? 4 : (comp_densidade_seca_p2 == comp_densidade_otima ? 2 : (comp_densidade_seca_p5 == comp_densidade_otima ? 5 : 1)))",
      vars: [
        { campo: "comp_densidade_seca_p1..p5", descricao: "Densidades secas dos 5 pontos (g/cm³)" },
        { campo: "comp_densidade_otima", descricao: "Densidade ótima (g/cm³)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Indicador interno (não normativo), auxiliar de rastreio do máximo " +
        "da DNIT 164/2013-ME §8.2. Indexador (1-5) do ponto experimental que " +
        "atingiu a densidade máxima (§8.2). Serve de rastreio para auditoria " +
        "— mostra de qual ponto da curva saíram `comp_densidade_otima` e " +
        "`comp_umidade_otima`. Ternário aninhado: primeiro match na ordem " +
        "p3, p4, p2, p5 retorna; default 1 em caso de empate (curva " +
        "achatada). A mesma ordem é usada em `comp_umidade_otima`, " +
        "garantindo que índice e umidade sempre apontem para o mesmo ponto.",
    },
    {
      id: "comp_curva_com_pico",
      output: "comp_curva_com_pico",
      formula_tex: "\\text{\\ curva\\_com\\_pico} = (i_{\\text{\\ ótimo}} \\notin \\{1, 5\\}) ? 1 : 0",
      formula_expr: "comp_ponto_otimo_idx == 1 || comp_ponto_otimo_idx == 5 ? 0 : 1",
      vars: [{ campo: "comp_ponto_otimo_idx", descricao: "Índice do ponto de densidade máxima (1-5)" }],
      norma: "DNIT 164/2013-ME §5.4 e §8.2 — curva precisa de ramo ascendente e descendente",
      nota:
        "Indicador interno (não normativo). Máximo no primeiro ou no último " +
        "ponto significa que a curva não tem ramo ascendente ou descendente: " +
        "o ótimo não está delimitado e o ensaio precisa de mais pontos (DNIT " +
        "164/2013-ME §5.4, §8.2). 0 = sem pico; 1 = com pico; null sem dados. " +
        "Declarado depois de `comp_ponto_otimo_idx`, que consome.",
    },
    {
      id: "comp_valida_curva",
      output: "comp_valida_curva",
      formula_tex: "\\text{\\ valida\\_curva} = (\\Delta \\rho_{\\text{\\ seca}} > 0.05) ? 1 : 0",
      formula_expr: "comp_densidade_seca_range > 0.05 ? 1 : 0",
      vars: [{ campo: "comp_densidade_seca_range", descricao: "Amplitude densidade seca (g/cm³)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Indicador interno (não normativo): amplitude de ρs ≤ 0,05 g/cm³ " +
        "sugere erro de leitura. A DNIT 164/2013-ME §5.4 exige apenas teores " +
        "crescentes e no mínimo cinco pontos. Não é gate.",
    },
    {
      id: "comp_status_otima",
      output: "comp_status_otima",
      formula_tex: "\\text{\\ status\\_ótima} = (\\rho_{\\text{\\ ótima}} \\in [1.6, 2.2]) ? 1 : 0",
      formula_expr: "comp_densidade_otima >= 1.6 && comp_densidade_otima <= 2.2 ? 1 : 0",
      vars: [{ campo: "comp_densidade_otima", descricao: "Densidade ótima (g/cm³)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Indicador interno (não normativo): faixa de plausibilidade 1,6–2,2 " +
        "g/cm³ para a ρs máxima de solos; não consta da DNIT 164/2013-ME. " +
        "Fora da faixa, revisar.",
    },

    // ==========================================================================
    // ABA 2 — ISC/CBR/EXPANSÃO nos 5 CPs da curva (49 fórmulas, T-187)
    // ==========================================================================

    // --- Ponto 1 da curva (6 fórmulas) ---
    {
      id: "cbr_p1_254",
      output: "cbr_p1_254",
      formula_tex: "\\text{ISC}_{1}^{(2.54)} = \\frac{P_{1}^{(2.54)}}{P_{\\text{\\ padrão}}^{(2.54)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p1_254) > 0 ? cbr_carga_corr_p1_254 : cbr_carga_p1_254) / cbr_carga_padrao_254 * 100",
      vars: [
        { campo: "cbr_carga_p1_254", descricao: "Carga lida no CP do ponto 1 a 2,54 mm (kN)" },
        { campo: "cbr_carga_corr_p1_254", descricao: "Carga corrigida do ponto 1 a 2,54 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_254", descricao: "Carga-padrão a 2,54 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 2,54 mm (0,1\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3); carga-padrão = pressão padrão da Tabela 3 × área do pistão. Com " +
        "ponto de inflexão na curva pressão × penetração, vale a carga lida na " +
        "curva corrigida pela tangente (§7.3, Anexo B Gráfico 1); a guarda " +
        "sum(...) > 0 trata a corrigida vazia ou 0 como ausente. Equivalente " +
        "AASHTO T193, mantida como referência. Corrigido em 2026-10 (T-187) — " +
        "antes: cbr_A_254_cbr_bruto = cbr_carga_A_254 / cbr_carga_padrao_254 * " +
        "100 e cbr_A_254_corrigido = bruto × cbr_fator_correcao_A, em 3 CPs " +
        "(A/B/C) fora da curva de compactação (norma citada: DNIT 172/2016-ME " +
        "§7.3, com a correção deixada para a T-187).",
    },
    {
      id: "cbr_p1_508",
      output: "cbr_p1_508",
      formula_tex: "\\text{ISC}_{1}^{(5.08)} = \\frac{P_{1}^{(5.08)}}{P_{\\text{\\ padrão}}^{(5.08)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p1_508) > 0 ? cbr_carga_corr_p1_508 : cbr_carga_p1_508) / cbr_carga_padrao_508 * 100",
      vars: [
        { campo: "cbr_carga_p1_508", descricao: "Carga lida no CP do ponto 1 a 5,08 mm (kN)" },
        { campo: "cbr_carga_corr_p1_508", descricao: "Carga corrigida do ponto 1 a 5,08 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_508", descricao: "Carga-padrão a 5,08 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 5,08 mm (0,2\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3), com a carga corrigida pela tangente quando informada (§7.3, " +
        "Anexo B Gráfico 1). Equivalente AASHTO T193, mantida como referência. " +
        "Corrigido em 2026-10 (T-187) — antes: cbr_A_508_cbr_bruto × " +
        "cbr_fator_correcao_A, em 3 CPs (A/B/C) fora da curva de compactação.",
    },
    {
      id: "cbr_p1_final",
      output: "cbr_p1_final",
      formula_tex: "\\text{ISC}_{1} = \\max(\\text{ISC}_{1}^{(2.54)}, \\text{ISC}_{1}^{(5.08)})",
      formula_expr: "max(cbr_p1_254, cbr_p1_508)",
      vars: [
        { campo: "cbr_p1_254", descricao: "ISC do ponto 1 a 2,54 mm (%)" },
        { campo: "cbr_p1_508", descricao: "ISC do ponto 1 a 5,08 mm (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.3",
      nota:
        "ISC do CP = maior valor entre as penetrações de 2,54 mm (0,1\") e " +
        "5,08 mm (0,2\") (DNIT 172/2016-ME §7.3). Corrigido em 2026-10 (T-187) " +
        "— antes: cbr_A_final/cbr_B_final/cbr_C_final, mesmo máximo sobre 3 CPs " +
        "fora da curva de compactação.",
    },
    {
      id: "exp_p1_delta_mm",
      output: "exp_p1_delta_mm",
      formula_tex: "\\Delta h_{1} = h_{\\text{\\ final},1} - h_{\\text{\\ inicial},1}",
      formula_expr: "exp_leitura_final_p1 - exp_leitura_inicial_p1",
      vars: [
        { campo: "exp_leitura_final_p1", descricao: "Leitura final do extensômetro, ponto 1 (mm)" },
        { campo: "exp_leitura_inicial_p1", descricao: "Leitura inicial do extensômetro, ponto 1 (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · Tabela 2",
      nota:
        "Variação da leitura do extensômetro entre o início e o fim dos 4 " +
        "dias de imersão (DNIT 172/2016-ME §6.2 e §7.2). Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_delta_mm (CPs A/B/C).",
    },
    {
      id: "exp_p1_pct",
      output: "exp_p1_pct",
      formula_tex: "\\text{Exp}_{1} = \\frac{\\Delta h_{1}}{h_{\\text{\\ CP}}} \\times 100",
      formula_expr: "exp_p1_delta_mm / exp_altura_cp * 100",
      vars: [
        { campo: "exp_p1_delta_mm", descricao: "Variação da leitura, ponto 1 (mm)" },
        { campo: "exp_altura_cp", descricao: "Altura CP CBR (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2",
      nota:
        "Expansão (%) = (leitura final − leitura inicial)/altura inicial do " +
        "CP × 100 (DNIT 172/2016-ME §7.2). Altura inicial = 114,3 mm no " +
        "molde da norma (ver exp_altura_cp). Corrigido em 2026-10 (T-187) — " +
        "antes: exp_A_pct (CPs A/B/C).",
    },
    {
      id: "isc_densidade_imersao_p1",
      output: "isc_densidade_imersao_p1",
      formula_tex: "\\rho_{\\text{\\ imers},1} = \\frac{m_{\\text{\\ úmida},1}}{V_{\\text{\\ CP}}}",
      formula_expr: "cbr_massa_umida_p1 / cbr_volume_cp",
      vars: [
        { campo: "cbr_massa_umida_p1", descricao: "Massa úmida do CP do ponto 1 após 96h (g)" },
        { campo: "cbr_volume_cp", descricao: "Volume CP CBR (cm³)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Indicador interno (não normativo): massa do CP após os 4 dias de " +
        "imersão (DNIT 172/2016-ME §6.2) ÷ volume inicial do molde. É massa " +
        "específica ÚMIDA e ignora o aumento de volume pela expansão; não é " +
        "a ρs da §7.1. Corrigido em 2026-10 (T-187) — antes: " +
        "isc_densidade_imersao_A (CPs A/B/C).",
    },

    // --- Ponto 2 da curva (6 fórmulas) ---
    {
      id: "cbr_p2_254",
      output: "cbr_p2_254",
      formula_tex: "\\text{ISC}_{2}^{(2.54)} = \\frac{P_{2}^{(2.54)}}{P_{\\text{\\ padrão}}^{(2.54)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p2_254) > 0 ? cbr_carga_corr_p2_254 : cbr_carga_p2_254) / cbr_carga_padrao_254 * 100",
      vars: [
        { campo: "cbr_carga_p2_254", descricao: "Carga lida no CP do ponto 2 a 2,54 mm (kN)" },
        { campo: "cbr_carga_corr_p2_254", descricao: "Carga corrigida do ponto 2 a 2,54 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_254", descricao: "Carga-padrão a 2,54 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 2,54 mm (0,1\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3); carga-padrão = pressão padrão da Tabela 3 × área do pistão. Com " +
        "ponto de inflexão na curva pressão × penetração, vale a carga lida na " +
        "curva corrigida pela tangente (§7.3, Anexo B Gráfico 1); a guarda " +
        "sum(...) > 0 trata a corrigida vazia ou 0 como ausente. Equivalente " +
        "AASHTO T193, mantida como referência. Corrigido em 2026-10 (T-187) — " +
        "antes: cbr_A_254_cbr_bruto = cbr_carga_A_254 / cbr_carga_padrao_254 * " +
        "100 e cbr_A_254_corrigido = bruto × cbr_fator_correcao_A, em 3 CPs " +
        "(A/B/C) fora da curva de compactação (norma citada: DNIT 172/2016-ME " +
        "§7.3, com a correção deixada para a T-187).",
    },
    {
      id: "cbr_p2_508",
      output: "cbr_p2_508",
      formula_tex: "\\text{ISC}_{2}^{(5.08)} = \\frac{P_{2}^{(5.08)}}{P_{\\text{\\ padrão}}^{(5.08)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p2_508) > 0 ? cbr_carga_corr_p2_508 : cbr_carga_p2_508) / cbr_carga_padrao_508 * 100",
      vars: [
        { campo: "cbr_carga_p2_508", descricao: "Carga lida no CP do ponto 2 a 5,08 mm (kN)" },
        { campo: "cbr_carga_corr_p2_508", descricao: "Carga corrigida do ponto 2 a 5,08 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_508", descricao: "Carga-padrão a 5,08 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 5,08 mm (0,2\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3), com a carga corrigida pela tangente quando informada (§7.3, " +
        "Anexo B Gráfico 1). Equivalente AASHTO T193, mantida como referência. " +
        "Corrigido em 2026-10 (T-187) — antes: cbr_A_508_cbr_bruto × " +
        "cbr_fator_correcao_A, em 3 CPs (A/B/C) fora da curva de compactação.",
    },
    {
      id: "cbr_p2_final",
      output: "cbr_p2_final",
      formula_tex: "\\text{ISC}_{2} = \\max(\\text{ISC}_{2}^{(2.54)}, \\text{ISC}_{2}^{(5.08)})",
      formula_expr: "max(cbr_p2_254, cbr_p2_508)",
      vars: [
        { campo: "cbr_p2_254", descricao: "ISC do ponto 2 a 2,54 mm (%)" },
        { campo: "cbr_p2_508", descricao: "ISC do ponto 2 a 5,08 mm (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.3",
      nota:
        "ISC do CP = maior valor entre as penetrações de 2,54 mm (0,1\") e " +
        "5,08 mm (0,2\") (DNIT 172/2016-ME §7.3). Corrigido em 2026-10 (T-187) " +
        "— antes: cbr_A_final/cbr_B_final/cbr_C_final, mesmo máximo sobre 3 CPs " +
        "fora da curva de compactação.",
    },
    {
      id: "exp_p2_delta_mm",
      output: "exp_p2_delta_mm",
      formula_tex: "\\Delta h_{2} = h_{\\text{\\ final},2} - h_{\\text{\\ inicial},2}",
      formula_expr: "exp_leitura_final_p2 - exp_leitura_inicial_p2",
      vars: [
        { campo: "exp_leitura_final_p2", descricao: "Leitura final do extensômetro, ponto 2 (mm)" },
        { campo: "exp_leitura_inicial_p2", descricao: "Leitura inicial do extensômetro, ponto 2 (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · Tabela 2",
      nota:
        "Variação da leitura do extensômetro entre o início e o fim dos 4 " +
        "dias de imersão (DNIT 172/2016-ME §6.2 e §7.2). Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_delta_mm (CPs A/B/C).",
    },
    {
      id: "exp_p2_pct",
      output: "exp_p2_pct",
      formula_tex: "\\text{Exp}_{2} = \\frac{\\Delta h_{2}}{h_{\\text{\\ CP}}} \\times 100",
      formula_expr: "exp_p2_delta_mm / exp_altura_cp * 100",
      vars: [
        { campo: "exp_p2_delta_mm", descricao: "Variação da leitura, ponto 2 (mm)" },
        { campo: "exp_altura_cp", descricao: "Altura CP CBR (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2",
      nota:
        "Expansão (%) = (leitura final − leitura inicial)/altura inicial do " +
        "CP × 100 (DNIT 172/2016-ME §7.2). Altura inicial = 114,3 mm no " +
        "molde da norma (ver exp_altura_cp). Corrigido em 2026-10 (T-187) — " +
        "antes: exp_A_pct (CPs A/B/C).",
    },
    {
      id: "isc_densidade_imersao_p2",
      output: "isc_densidade_imersao_p2",
      formula_tex: "\\rho_{\\text{\\ imers},2} = \\frac{m_{\\text{\\ úmida},2}}{V_{\\text{\\ CP}}}",
      formula_expr: "cbr_massa_umida_p2 / cbr_volume_cp",
      vars: [
        { campo: "cbr_massa_umida_p2", descricao: "Massa úmida do CP do ponto 2 após 96h (g)" },
        { campo: "cbr_volume_cp", descricao: "Volume CP CBR (cm³)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Indicador interno (não normativo): massa do CP após os 4 dias de " +
        "imersão (DNIT 172/2016-ME §6.2) ÷ volume inicial do molde. É massa " +
        "específica ÚMIDA e ignora o aumento de volume pela expansão; não é " +
        "a ρs da §7.1. Corrigido em 2026-10 (T-187) — antes: " +
        "isc_densidade_imersao_A (CPs A/B/C).",
    },

    // --- Ponto 3 da curva (6 fórmulas) ---
    {
      id: "cbr_p3_254",
      output: "cbr_p3_254",
      formula_tex: "\\text{ISC}_{3}^{(2.54)} = \\frac{P_{3}^{(2.54)}}{P_{\\text{\\ padrão}}^{(2.54)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p3_254) > 0 ? cbr_carga_corr_p3_254 : cbr_carga_p3_254) / cbr_carga_padrao_254 * 100",
      vars: [
        { campo: "cbr_carga_p3_254", descricao: "Carga lida no CP do ponto 3 a 2,54 mm (kN)" },
        { campo: "cbr_carga_corr_p3_254", descricao: "Carga corrigida do ponto 3 a 2,54 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_254", descricao: "Carga-padrão a 2,54 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 2,54 mm (0,1\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3); carga-padrão = pressão padrão da Tabela 3 × área do pistão. Com " +
        "ponto de inflexão na curva pressão × penetração, vale a carga lida na " +
        "curva corrigida pela tangente (§7.3, Anexo B Gráfico 1); a guarda " +
        "sum(...) > 0 trata a corrigida vazia ou 0 como ausente. Equivalente " +
        "AASHTO T193, mantida como referência. Corrigido em 2026-10 (T-187) — " +
        "antes: cbr_A_254_cbr_bruto = cbr_carga_A_254 / cbr_carga_padrao_254 * " +
        "100 e cbr_A_254_corrigido = bruto × cbr_fator_correcao_A, em 3 CPs " +
        "(A/B/C) fora da curva de compactação (norma citada: DNIT 172/2016-ME " +
        "§7.3, com a correção deixada para a T-187).",
    },
    {
      id: "cbr_p3_508",
      output: "cbr_p3_508",
      formula_tex: "\\text{ISC}_{3}^{(5.08)} = \\frac{P_{3}^{(5.08)}}{P_{\\text{\\ padrão}}^{(5.08)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p3_508) > 0 ? cbr_carga_corr_p3_508 : cbr_carga_p3_508) / cbr_carga_padrao_508 * 100",
      vars: [
        { campo: "cbr_carga_p3_508", descricao: "Carga lida no CP do ponto 3 a 5,08 mm (kN)" },
        { campo: "cbr_carga_corr_p3_508", descricao: "Carga corrigida do ponto 3 a 5,08 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_508", descricao: "Carga-padrão a 5,08 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 5,08 mm (0,2\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3), com a carga corrigida pela tangente quando informada (§7.3, " +
        "Anexo B Gráfico 1). Equivalente AASHTO T193, mantida como referência. " +
        "Corrigido em 2026-10 (T-187) — antes: cbr_A_508_cbr_bruto × " +
        "cbr_fator_correcao_A, em 3 CPs (A/B/C) fora da curva de compactação.",
    },
    {
      id: "cbr_p3_final",
      output: "cbr_p3_final",
      formula_tex: "\\text{ISC}_{3} = \\max(\\text{ISC}_{3}^{(2.54)}, \\text{ISC}_{3}^{(5.08)})",
      formula_expr: "max(cbr_p3_254, cbr_p3_508)",
      vars: [
        { campo: "cbr_p3_254", descricao: "ISC do ponto 3 a 2,54 mm (%)" },
        { campo: "cbr_p3_508", descricao: "ISC do ponto 3 a 5,08 mm (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.3",
      nota:
        "ISC do CP = maior valor entre as penetrações de 2,54 mm (0,1\") e " +
        "5,08 mm (0,2\") (DNIT 172/2016-ME §7.3). Corrigido em 2026-10 (T-187) " +
        "— antes: cbr_A_final/cbr_B_final/cbr_C_final, mesmo máximo sobre 3 CPs " +
        "fora da curva de compactação.",
    },
    {
      id: "exp_p3_delta_mm",
      output: "exp_p3_delta_mm",
      formula_tex: "\\Delta h_{3} = h_{\\text{\\ final},3} - h_{\\text{\\ inicial},3}",
      formula_expr: "exp_leitura_final_p3 - exp_leitura_inicial_p3",
      vars: [
        { campo: "exp_leitura_final_p3", descricao: "Leitura final do extensômetro, ponto 3 (mm)" },
        { campo: "exp_leitura_inicial_p3", descricao: "Leitura inicial do extensômetro, ponto 3 (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · Tabela 2",
      nota:
        "Variação da leitura do extensômetro entre o início e o fim dos 4 " +
        "dias de imersão (DNIT 172/2016-ME §6.2 e §7.2). Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_delta_mm (CPs A/B/C).",
    },
    {
      id: "exp_p3_pct",
      output: "exp_p3_pct",
      formula_tex: "\\text{Exp}_{3} = \\frac{\\Delta h_{3}}{h_{\\text{\\ CP}}} \\times 100",
      formula_expr: "exp_p3_delta_mm / exp_altura_cp * 100",
      vars: [
        { campo: "exp_p3_delta_mm", descricao: "Variação da leitura, ponto 3 (mm)" },
        { campo: "exp_altura_cp", descricao: "Altura CP CBR (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2",
      nota:
        "Expansão (%) = (leitura final − leitura inicial)/altura inicial do " +
        "CP × 100 (DNIT 172/2016-ME §7.2). Altura inicial = 114,3 mm no " +
        "molde da norma (ver exp_altura_cp). Corrigido em 2026-10 (T-187) — " +
        "antes: exp_A_pct (CPs A/B/C).",
    },
    {
      id: "isc_densidade_imersao_p3",
      output: "isc_densidade_imersao_p3",
      formula_tex: "\\rho_{\\text{\\ imers},3} = \\frac{m_{\\text{\\ úmida},3}}{V_{\\text{\\ CP}}}",
      formula_expr: "cbr_massa_umida_p3 / cbr_volume_cp",
      vars: [
        { campo: "cbr_massa_umida_p3", descricao: "Massa úmida do CP do ponto 3 após 96h (g)" },
        { campo: "cbr_volume_cp", descricao: "Volume CP CBR (cm³)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Indicador interno (não normativo): massa do CP após os 4 dias de " +
        "imersão (DNIT 172/2016-ME §6.2) ÷ volume inicial do molde. É massa " +
        "específica ÚMIDA e ignora o aumento de volume pela expansão; não é " +
        "a ρs da §7.1. Corrigido em 2026-10 (T-187) — antes: " +
        "isc_densidade_imersao_A (CPs A/B/C).",
    },

    // --- Ponto 4 da curva (6 fórmulas) ---
    {
      id: "cbr_p4_254",
      output: "cbr_p4_254",
      formula_tex: "\\text{ISC}_{4}^{(2.54)} = \\frac{P_{4}^{(2.54)}}{P_{\\text{\\ padrão}}^{(2.54)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p4_254) > 0 ? cbr_carga_corr_p4_254 : cbr_carga_p4_254) / cbr_carga_padrao_254 * 100",
      vars: [
        { campo: "cbr_carga_p4_254", descricao: "Carga lida no CP do ponto 4 a 2,54 mm (kN)" },
        { campo: "cbr_carga_corr_p4_254", descricao: "Carga corrigida do ponto 4 a 2,54 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_254", descricao: "Carga-padrão a 2,54 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 2,54 mm (0,1\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3); carga-padrão = pressão padrão da Tabela 3 × área do pistão. Com " +
        "ponto de inflexão na curva pressão × penetração, vale a carga lida na " +
        "curva corrigida pela tangente (§7.3, Anexo B Gráfico 1); a guarda " +
        "sum(...) > 0 trata a corrigida vazia ou 0 como ausente. Equivalente " +
        "AASHTO T193, mantida como referência. Corrigido em 2026-10 (T-187) — " +
        "antes: cbr_A_254_cbr_bruto = cbr_carga_A_254 / cbr_carga_padrao_254 * " +
        "100 e cbr_A_254_corrigido = bruto × cbr_fator_correcao_A, em 3 CPs " +
        "(A/B/C) fora da curva de compactação (norma citada: DNIT 172/2016-ME " +
        "§7.3, com a correção deixada para a T-187).",
    },
    {
      id: "cbr_p4_508",
      output: "cbr_p4_508",
      formula_tex: "\\text{ISC}_{4}^{(5.08)} = \\frac{P_{4}^{(5.08)}}{P_{\\text{\\ padrão}}^{(5.08)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p4_508) > 0 ? cbr_carga_corr_p4_508 : cbr_carga_p4_508) / cbr_carga_padrao_508 * 100",
      vars: [
        { campo: "cbr_carga_p4_508", descricao: "Carga lida no CP do ponto 4 a 5,08 mm (kN)" },
        { campo: "cbr_carga_corr_p4_508", descricao: "Carga corrigida do ponto 4 a 5,08 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_508", descricao: "Carga-padrão a 5,08 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 5,08 mm (0,2\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3), com a carga corrigida pela tangente quando informada (§7.3, " +
        "Anexo B Gráfico 1). Equivalente AASHTO T193, mantida como referência. " +
        "Corrigido em 2026-10 (T-187) — antes: cbr_A_508_cbr_bruto × " +
        "cbr_fator_correcao_A, em 3 CPs (A/B/C) fora da curva de compactação.",
    },
    {
      id: "cbr_p4_final",
      output: "cbr_p4_final",
      formula_tex: "\\text{ISC}_{4} = \\max(\\text{ISC}_{4}^{(2.54)}, \\text{ISC}_{4}^{(5.08)})",
      formula_expr: "max(cbr_p4_254, cbr_p4_508)",
      vars: [
        { campo: "cbr_p4_254", descricao: "ISC do ponto 4 a 2,54 mm (%)" },
        { campo: "cbr_p4_508", descricao: "ISC do ponto 4 a 5,08 mm (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.3",
      nota:
        "ISC do CP = maior valor entre as penetrações de 2,54 mm (0,1\") e " +
        "5,08 mm (0,2\") (DNIT 172/2016-ME §7.3). Corrigido em 2026-10 (T-187) " +
        "— antes: cbr_A_final/cbr_B_final/cbr_C_final, mesmo máximo sobre 3 CPs " +
        "fora da curva de compactação.",
    },
    {
      id: "exp_p4_delta_mm",
      output: "exp_p4_delta_mm",
      formula_tex: "\\Delta h_{4} = h_{\\text{\\ final},4} - h_{\\text{\\ inicial},4}",
      formula_expr: "exp_leitura_final_p4 - exp_leitura_inicial_p4",
      vars: [
        { campo: "exp_leitura_final_p4", descricao: "Leitura final do extensômetro, ponto 4 (mm)" },
        { campo: "exp_leitura_inicial_p4", descricao: "Leitura inicial do extensômetro, ponto 4 (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · Tabela 2",
      nota:
        "Variação da leitura do extensômetro entre o início e o fim dos 4 " +
        "dias de imersão (DNIT 172/2016-ME §6.2 e §7.2). Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_delta_mm (CPs A/B/C).",
    },
    {
      id: "exp_p4_pct",
      output: "exp_p4_pct",
      formula_tex: "\\text{Exp}_{4} = \\frac{\\Delta h_{4}}{h_{\\text{\\ CP}}} \\times 100",
      formula_expr: "exp_p4_delta_mm / exp_altura_cp * 100",
      vars: [
        { campo: "exp_p4_delta_mm", descricao: "Variação da leitura, ponto 4 (mm)" },
        { campo: "exp_altura_cp", descricao: "Altura CP CBR (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2",
      nota:
        "Expansão (%) = (leitura final − leitura inicial)/altura inicial do " +
        "CP × 100 (DNIT 172/2016-ME §7.2). Altura inicial = 114,3 mm no " +
        "molde da norma (ver exp_altura_cp). Corrigido em 2026-10 (T-187) — " +
        "antes: exp_A_pct (CPs A/B/C).",
    },
    {
      id: "isc_densidade_imersao_p4",
      output: "isc_densidade_imersao_p4",
      formula_tex: "\\rho_{\\text{\\ imers},4} = \\frac{m_{\\text{\\ úmida},4}}{V_{\\text{\\ CP}}}",
      formula_expr: "cbr_massa_umida_p4 / cbr_volume_cp",
      vars: [
        { campo: "cbr_massa_umida_p4", descricao: "Massa úmida do CP do ponto 4 após 96h (g)" },
        { campo: "cbr_volume_cp", descricao: "Volume CP CBR (cm³)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Indicador interno (não normativo): massa do CP após os 4 dias de " +
        "imersão (DNIT 172/2016-ME §6.2) ÷ volume inicial do molde. É massa " +
        "específica ÚMIDA e ignora o aumento de volume pela expansão; não é " +
        "a ρs da §7.1. Corrigido em 2026-10 (T-187) — antes: " +
        "isc_densidade_imersao_A (CPs A/B/C).",
    },

    // --- Ponto 5 da curva (6 fórmulas) ---
    {
      id: "cbr_p5_254",
      output: "cbr_p5_254",
      formula_tex: "\\text{ISC}_{5}^{(2.54)} = \\frac{P_{5}^{(2.54)}}{P_{\\text{\\ padrão}}^{(2.54)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p5_254) > 0 ? cbr_carga_corr_p5_254 : cbr_carga_p5_254) / cbr_carga_padrao_254 * 100",
      vars: [
        { campo: "cbr_carga_p5_254", descricao: "Carga lida no CP do ponto 5 a 2,54 mm (kN)" },
        { campo: "cbr_carga_corr_p5_254", descricao: "Carga corrigida do ponto 5 a 2,54 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_254", descricao: "Carga-padrão a 2,54 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 2,54 mm (0,1\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3); carga-padrão = pressão padrão da Tabela 3 × área do pistão. Com " +
        "ponto de inflexão na curva pressão × penetração, vale a carga lida na " +
        "curva corrigida pela tangente (§7.3, Anexo B Gráfico 1); a guarda " +
        "sum(...) > 0 trata a corrigida vazia ou 0 como ausente. Equivalente " +
        "AASHTO T193, mantida como referência. Corrigido em 2026-10 (T-187) — " +
        "antes: cbr_A_254_cbr_bruto = cbr_carga_A_254 / cbr_carga_padrao_254 * " +
        "100 e cbr_A_254_corrigido = bruto × cbr_fator_correcao_A, em 3 CPs " +
        "(A/B/C) fora da curva de compactação (norma citada: DNIT 172/2016-ME " +
        "§7.3, com a correção deixada para a T-187).",
    },
    {
      id: "cbr_p5_508",
      output: "cbr_p5_508",
      formula_tex: "\\text{ISC}_{5}^{(5.08)} = \\frac{P_{5}^{(5.08)}}{P_{\\text{\\ padrão}}^{(5.08)}} \\times 100,\\ P = P^{\\text{\\ corr}} \\text{\\ se informada}",
      formula_expr: "(sum(cbr_carga_corr_p5_508) > 0 ? cbr_carga_corr_p5_508 : cbr_carga_p5_508) / cbr_carga_padrao_508 * 100",
      vars: [
        { campo: "cbr_carga_p5_508", descricao: "Carga lida no CP do ponto 5 a 5,08 mm (kN)" },
        { campo: "cbr_carga_corr_p5_508", descricao: "Carga corrigida do ponto 5 a 5,08 mm (§7.3, Anexo B) (kN), opcional" },
        { campo: "cbr_carga_padrao_508", descricao: "Carga-padrão a 5,08 mm (DNIT 172/2016-ME Tab. 3) (kN)" },
      ],
      norma: "DNIT 172/2016-ME §7.3 · Tabela 3 · Anexo B",
      nota:
        "ISC a 5,08 mm (0,2\") = carga ÷ carga-padrão × 100 (DNIT 172/2016-ME " +
        "§7.3), com a carga corrigida pela tangente quando informada (§7.3, " +
        "Anexo B Gráfico 1). Equivalente AASHTO T193, mantida como referência. " +
        "Corrigido em 2026-10 (T-187) — antes: cbr_A_508_cbr_bruto × " +
        "cbr_fator_correcao_A, em 3 CPs (A/B/C) fora da curva de compactação.",
    },
    {
      id: "cbr_p5_final",
      output: "cbr_p5_final",
      formula_tex: "\\text{ISC}_{5} = \\max(\\text{ISC}_{5}^{(2.54)}, \\text{ISC}_{5}^{(5.08)})",
      formula_expr: "max(cbr_p5_254, cbr_p5_508)",
      vars: [
        { campo: "cbr_p5_254", descricao: "ISC do ponto 5 a 2,54 mm (%)" },
        { campo: "cbr_p5_508", descricao: "ISC do ponto 5 a 5,08 mm (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.3",
      nota:
        "ISC do CP = maior valor entre as penetrações de 2,54 mm (0,1\") e " +
        "5,08 mm (0,2\") (DNIT 172/2016-ME §7.3). Corrigido em 2026-10 (T-187) " +
        "— antes: cbr_A_final/cbr_B_final/cbr_C_final, mesmo máximo sobre 3 CPs " +
        "fora da curva de compactação.",
    },
    {
      id: "exp_p5_delta_mm",
      output: "exp_p5_delta_mm",
      formula_tex: "\\Delta h_{5} = h_{\\text{\\ final},5} - h_{\\text{\\ inicial},5}",
      formula_expr: "exp_leitura_final_p5 - exp_leitura_inicial_p5",
      vars: [
        { campo: "exp_leitura_final_p5", descricao: "Leitura final do extensômetro, ponto 5 (mm)" },
        { campo: "exp_leitura_inicial_p5", descricao: "Leitura inicial do extensômetro, ponto 5 (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · Tabela 2",
      nota:
        "Variação da leitura do extensômetro entre o início e o fim dos 4 " +
        "dias de imersão (DNIT 172/2016-ME §6.2 e §7.2). Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_delta_mm (CPs A/B/C).",
    },
    {
      id: "exp_p5_pct",
      output: "exp_p5_pct",
      formula_tex: "\\text{Exp}_{5} = \\frac{\\Delta h_{5}}{h_{\\text{\\ CP}}} \\times 100",
      formula_expr: "exp_p5_delta_mm / exp_altura_cp * 100",
      vars: [
        { campo: "exp_p5_delta_mm", descricao: "Variação da leitura, ponto 5 (mm)" },
        { campo: "exp_altura_cp", descricao: "Altura CP CBR (mm)" },
      ],
      norma: "DNIT 172/2016-ME §7.2",
      nota:
        "Expansão (%) = (leitura final − leitura inicial)/altura inicial do " +
        "CP × 100 (DNIT 172/2016-ME §7.2). Altura inicial = 114,3 mm no " +
        "molde da norma (ver exp_altura_cp). Corrigido em 2026-10 (T-187) — " +
        "antes: exp_A_pct (CPs A/B/C).",
    },
    {
      id: "isc_densidade_imersao_p5",
      output: "isc_densidade_imersao_p5",
      formula_tex: "\\rho_{\\text{\\ imers},5} = \\frac{m_{\\text{\\ úmida},5}}{V_{\\text{\\ CP}}}",
      formula_expr: "cbr_massa_umida_p5 / cbr_volume_cp",
      vars: [
        { campo: "cbr_massa_umida_p5", descricao: "Massa úmida do CP do ponto 5 após 96h (g)" },
        { campo: "cbr_volume_cp", descricao: "Volume CP CBR (cm³)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Indicador interno (não normativo): massa do CP após os 4 dias de " +
        "imersão (DNIT 172/2016-ME §6.2) ÷ volume inicial do molde. É massa " +
        "específica ÚMIDA e ignora o aumento de volume pela expansão; não é " +
        "a ρs da §7.1. Corrigido em 2026-10 (T-187) — antes: " +
        "isc_densidade_imersao_A (CPs A/B/C).",
    },

    // --- ISC e expansão finais pela curva (2) — DNIT 172/2016-ME §8.2 ---
    {
      id: "isc_final",
      output: "isc_final",
      formula_tex: "\\text{ISC}_{\\text{\\ final}} = \\text{interp}(w_{\\text{\\ ótima}};\\ (w_i, \\text{ISC}_i)_{i=1..5})",
      formula_expr:
        "abs(comp_ponto_otimo_idx == 1 ? cbr_p1_final : (comp_ponto_otimo_idx == 2 ? cbr_p2_final : (comp_ponto_otimo_idx == 3 ? cbr_p3_final : (comp_ponto_otimo_idx == 4 ? cbr_p4_final : cbr_p5_final)))) >= 0 ? interp(comp_umidade_otima, comp_umidade_p1, cbr_p1_final, comp_umidade_p2, cbr_p2_final, comp_umidade_p3, cbr_p3_final, comp_umidade_p4, cbr_p4_final, comp_umidade_p5, cbr_p5_final) : isc_ponto_otimo_sem_ensaio",
      vars: [
        { campo: "comp_ponto_otimo_idx", descricao: "Índice do ponto de densidade máxima (1-5)" },
        { campo: "comp_umidade_otima", descricao: "Umidade ótima da curva de compactação (%)" },
        { campo: "comp_umidade_p1", descricao: "Umidade de moldagem do ponto 1 (%)" },
        { campo: "comp_umidade_p2", descricao: "Umidade de moldagem do ponto 2 (%)" },
        { campo: "comp_umidade_p3", descricao: "Umidade de moldagem do ponto 3 (%)" },
        { campo: "comp_umidade_p4", descricao: "Umidade de moldagem do ponto 4 (%)" },
        { campo: "comp_umidade_p5", descricao: "Umidade de moldagem do ponto 5 (%)" },
        { campo: "cbr_p1_final", descricao: "ISC do ponto 1 (%)" },
        { campo: "cbr_p2_final", descricao: "ISC do ponto 2 (%)" },
        { campo: "cbr_p3_final", descricao: "ISC do ponto 3 (%)" },
        { campo: "cbr_p4_final", descricao: "ISC do ponto 4 (%)" },
        { campo: "cbr_p5_final", descricao: "ISC do ponto 5 (%)" },
      ],
      norma: "DNIT 172/2016-ME §8.2 (ordenada da curva ISC × umidade de moldagem na umidade ótima)",
      nota:
        "DNIT 172/2016-ME §6.1.4 e §8.2: os CPs do ISC são os da própria curva " +
        "de compactação e o ISC final é a ordenada da curva ISC × umidade de " +
        "moldagem na umidade ótima. interp() liga os 5 pontos por retas; como " +
        "a umidade ótima é a de um dos pontos (comp_umidade_otima), o resultado " +
        "é o ISC desse ponto. Guarda (revisão final T-187, SPECS " +
        "§Qualidade-Formulas-R3 — status nunca finge aprovação): sem o ISC " +
        "do próprio ponto ótimo (cbr_p{i}_final vazio) o resultado é null — " +
        "interp() preencheria a lacuna com os vizinhos e aprovaria um ensaio " +
        "não feito. abs(x) >= 0 vale para qualquer número e é null quando x " +
        "é null; isc_ponto_otimo_sem_ensaio é variável inexistente (null). " +
        "Vizinho sem ensaio não bloqueia: a ordenada é a do próprio ponto. " +
        "Corrigido em 2026-10 (T-187) — antes: " +
        "isc_cbr_media = (cbr_A_final + cbr_B_final + cbr_C_final) / 3, média " +
        "de 3 CPs fora da curva (estatística descritiva, não normativa).",
    },
    {
      id: "isc_expansao_final",
      output: "isc_expansao_final",
      formula_tex: "\\text{Exp}_{\\text{\\ final}} = \\text{interp}(w_{\\text{\\ ótima}};\\ (w_i, \\text{Exp}_i)_{i=1..5})",
      formula_expr:
        "abs(comp_ponto_otimo_idx == 1 ? exp_p1_pct : (comp_ponto_otimo_idx == 2 ? exp_p2_pct : (comp_ponto_otimo_idx == 3 ? exp_p3_pct : (comp_ponto_otimo_idx == 4 ? exp_p4_pct : exp_p5_pct)))) >= 0 ? interp(comp_umidade_otima, comp_umidade_p1, exp_p1_pct, comp_umidade_p2, exp_p2_pct, comp_umidade_p3, exp_p3_pct, comp_umidade_p4, exp_p4_pct, comp_umidade_p5, exp_p5_pct) : isc_ponto_otimo_sem_ensaio",
      vars: [
        { campo: "comp_ponto_otimo_idx", descricao: "Índice do ponto de densidade máxima (1-5)" },
        { campo: "comp_umidade_otima", descricao: "Umidade ótima da curva de compactação (%)" },
        { campo: "comp_umidade_p1", descricao: "Umidade de moldagem do ponto 1 (%)" },
        { campo: "comp_umidade_p2", descricao: "Umidade de moldagem do ponto 2 (%)" },
        { campo: "comp_umidade_p3", descricao: "Umidade de moldagem do ponto 3 (%)" },
        { campo: "comp_umidade_p4", descricao: "Umidade de moldagem do ponto 4 (%)" },
        { campo: "comp_umidade_p5", descricao: "Umidade de moldagem do ponto 5 (%)" },
        { campo: "exp_p1_pct", descricao: "Expansão do ponto 1 (%)" },
        { campo: "exp_p2_pct", descricao: "Expansão do ponto 2 (%)" },
        { campo: "exp_p3_pct", descricao: "Expansão do ponto 3 (%)" },
        { campo: "exp_p4_pct", descricao: "Expansão do ponto 4 (%)" },
        { campo: "exp_p5_pct", descricao: "Expansão do ponto 5 (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 e §8.2 (ordenada da curva expansão × umidade na umidade ótima — Ruling R3-1)",
      nota:
        "Ruling R3-1 (SPECS §Qualidade-Formulas-R3 §4): a DNIT 172/2016-ME " +
        "§7.2 calcula a expansão por CP e não define a expansão final; adotada " +
        "a mesma construção do ISC (§8.2), a ordenada da curva expansão × " +
        "umidade de moldagem na umidade ótima. 'CP da ótima' coincide com esta " +
        "quando a ótima é um dos pontos; 'média' misturaria umidades. Mesma " +
        "guarda de isc_final: sem a expansão do próprio ponto ótimo " +
        "(exp_p{i}_pct vazio) → null, nunca interpolação dos vizinhos " +
        "(abs() aceita expansão negativa). Corrigido " +
        "em 2026-10 (T-187) — antes: isc_expansao_media = (exp_A_pct + " +
        "exp_B_pct + exp_C_pct) / 3.",
    },

    // --- Estatísticas sobre p1..p5 (8) ---
    {
      id: "isc_cbr_max",
      output: "isc_cbr_max",
      formula_tex: "\\text{ISC}_{\\max} = \\max_i \\text{ISC}_i",
      formula_expr: "max(cbr_p1_final, cbr_p2_final, cbr_p3_final, cbr_p4_final, cbr_p5_final)",
      vars: [
        { campo: "cbr_p1_final", descricao: "ISC do ponto 1 (%)" },
        { campo: "cbr_p2_final", descricao: "ISC do ponto 2 (%)" },
        { campo: "cbr_p3_final", descricao: "ISC do ponto 3 (%)" },
        { campo: "cbr_p4_final", descricao: "ISC do ponto 4 (%)" },
        { campo: "cbr_p5_final", descricao: "ISC do ponto 5 (%)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota: "Corrigido em 2026-10 (T-187) — antes: max(cbr_A_final, cbr_B_final, cbr_C_final).",
    },
    {
      id: "isc_cbr_min",
      output: "isc_cbr_min",
      formula_tex: "\\text{ISC}_{\\min} = \\min_i \\text{ISC}_i",
      formula_expr: "min(cbr_p1_final, cbr_p2_final, cbr_p3_final, cbr_p4_final, cbr_p5_final)",
      vars: [
        { campo: "cbr_p1_final", descricao: "ISC do ponto 1 (%)" },
        { campo: "cbr_p2_final", descricao: "ISC do ponto 2 (%)" },
        { campo: "cbr_p3_final", descricao: "ISC do ponto 3 (%)" },
        { campo: "cbr_p4_final", descricao: "ISC do ponto 4 (%)" },
        { campo: "cbr_p5_final", descricao: "ISC do ponto 5 (%)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota: "Corrigido em 2026-10 (T-187) — antes: min(cbr_A_final, cbr_B_final, cbr_C_final).",
    },
    {
      id: "isc_cbr_range",
      output: "isc_cbr_range",
      formula_tex: "\\Delta\\text{ISC} = \\text{ISC}_{\\max} - \\text{ISC}_{\\min}",
      formula_expr: "isc_cbr_max - isc_cbr_min",
      vars: [
        { campo: "isc_cbr_max", descricao: "ISC máximo dos pontos (%)" },
        { campo: "isc_cbr_min", descricao: "ISC mínimo dos pontos (%)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota:
        "Amplitude dos ISC dos 5 CPs da curva. A DNIT 172/2016-ME não fixa " +
        "dispersão admissível; CPs de umidades diferentes têm ISC diferentes " +
        "por natureza. A amplitude relativa isc_cbr_desvio_pct (sobre a média " +
        "de 3 CPs) saiu com isc_cbr_media (T-187).",
    },
    {
      id: "isc_cbr_stddev",
      output: "isc_cbr_stddev",
      formula_tex: "\\sigma_{\\text{ISC}} = \\text{stddev}(\\text{ISC}_{1..5})",
      formula_expr: "stddev_sample(cbr_p1_final, cbr_p2_final, cbr_p3_final, cbr_p4_final, cbr_p5_final)",
      vars: [
        { campo: "cbr_p1_final", descricao: "ISC do ponto 1 (%)" },
        { campo: "cbr_p2_final", descricao: "ISC do ponto 2 (%)" },
        { campo: "cbr_p3_final", descricao: "ISC do ponto 3 (%)" },
        { campo: "cbr_p4_final", descricao: "ISC do ponto 4 (%)" },
        { campo: "cbr_p5_final", descricao: "ISC do ponto 5 (%)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota: "Corrigido em 2026-10 (T-187) — antes: stddev_sample(cbr_A_final, cbr_B_final, cbr_C_final).",
    },
    {
      id: "isc_expansao_max",
      output: "isc_expansao_max",
      formula_tex: "\\text{Exp}_{\\max} = \\max_i \\text{Exp}_i",
      formula_expr: "max(exp_p1_pct, exp_p2_pct, exp_p3_pct, exp_p4_pct, exp_p5_pct)",
      vars: [
        { campo: "exp_p1_pct", descricao: "Expansão do ponto 1 (%)" },
        { campo: "exp_p2_pct", descricao: "Expansão do ponto 2 (%)" },
        { campo: "exp_p3_pct", descricao: "Expansão do ponto 3 (%)" },
        { campo: "exp_p4_pct", descricao: "Expansão do ponto 4 (%)" },
        { campo: "exp_p5_pct", descricao: "Expansão do ponto 5 (%)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota: "Corrigido em 2026-10 (T-187) — antes: max(exp_A_pct, exp_B_pct, exp_C_pct).",
    },
    {
      id: "isc_expansao_min",
      output: "isc_expansao_min",
      formula_tex: "\\text{Exp}_{\\min} = \\min_i \\text{Exp}_i",
      formula_expr: "min(exp_p1_pct, exp_p2_pct, exp_p3_pct, exp_p4_pct, exp_p5_pct)",
      vars: [
        { campo: "exp_p1_pct", descricao: "Expansão do ponto 1 (%)" },
        { campo: "exp_p2_pct", descricao: "Expansão do ponto 2 (%)" },
        { campo: "exp_p3_pct", descricao: "Expansão do ponto 3 (%)" },
        { campo: "exp_p4_pct", descricao: "Expansão do ponto 4 (%)" },
        { campo: "exp_p5_pct", descricao: "Expansão do ponto 5 (%)" },
      ],
      norma: "estatística descritiva (não normativa)",
      nota: "Corrigido em 2026-10 (T-187) — antes: min(exp_A_pct, exp_B_pct, exp_C_pct).",
    },
    {
      id: "isc_expansao_range",
      output: "isc_expansao_range",
      formula_tex: "\\Delta\\text{Exp} = \\text{Exp}_{\\max} - \\text{Exp}_{\\min}",
      formula_expr: "isc_expansao_max - isc_expansao_min",
      vars: [
        { campo: "isc_expansao_max", descricao: "Expansão máxima dos pontos (%)" },
        { campo: "isc_expansao_min", descricao: "Expansão mínima dos pontos (%)" },
      ],
      norma: "estatística descritiva (não normativa)",
    },
    {
      id: "isc_densidade_imersao_media",
      output: "isc_densidade_imersao_media",
      formula_tex: "\\bar{\\rho}_{\\text{\\ imers}} = \\text{avg}(\\rho_{\\text{\\ imers},1..5})",
      formula_expr:
        "avg(isc_densidade_imersao_p1, isc_densidade_imersao_p2, isc_densidade_imersao_p3, isc_densidade_imersao_p4, isc_densidade_imersao_p5)",
      vars: [
        { campo: "isc_densidade_imersao_p1", descricao: "Densidade pós-imersão, ponto 1 (g/cm³)" },
        { campo: "isc_densidade_imersao_p2", descricao: "Densidade pós-imersão, ponto 2 (g/cm³)" },
        { campo: "isc_densidade_imersao_p3", descricao: "Densidade pós-imersão, ponto 3 (g/cm³)" },
        { campo: "isc_densidade_imersao_p4", descricao: "Densidade pós-imersão, ponto 4 (g/cm³)" },
        { campo: "isc_densidade_imersao_p5", descricao: "Densidade pós-imersão, ponto 5 (g/cm³)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Média das massas específicas úmidas pós-imersão informadas (avg ignora " +
        "pontos sem massa). Corrigido em 2026-10 (T-187) — antes: " +
        "(isc_densidade_imersao_A + isc_densidade_imersao_B + " +
        "isc_densidade_imersao_C) / 3.",
    },

    // --- Classificação e status por camada (3 + 5 por ponto) ---
    {
      id: "isc_cbr_classificacao",
      output: "isc_cbr_classificacao",
      formula_tex:
        "\\text{class} = \\text{ISC}_{\\text{\\ final}} \\geq 80 ? 1 : (\\text{ISC}_{\\text{\\ final}} \\geq 20 ? 2 : 3)",
      formula_expr: "isc_final >= 80 ? 1 : (isc_final >= 20 ? 2 : 3)",
      vars: [{ campo: "isc_final", descricao: "ISC final pela curva (%)" }],
      norma: "indicador interno (não normativo)",
      nota:
        "Triagem: 1=ótimo (≥80%), 2=bom (20-80%), 3=fraco (<20%). " +
        "Verificado em 2026-08-29 contra a DNIT 172/2016-ME (norma do " +
        "ensaio): ela fixa apenas o CÁLCULO do ISC — não estabelece " +
        "classificação por faixa. Os limiares 80/20 refletem a ordem de " +
        "grandeza usualmente exigida para base (ISC alto) e sub-base " +
        "(ISC intermediário), mas o critério de aceitação real é o da " +
        "camada, não deste indicador. Não é gate de aprovação — o gate é " +
        "`isc_cbr_status_contrato`. Corrigido em 2026-10 (T-187) — antes: " +
        "lia isc_cbr_media (média de 3 CPs).",
    },
    {
      id: "isc_cbr_status_contrato",
      output: "isc_cbr_status_contrato",
      formula_tex:
        "\\text{\\ status}_{\\text{ISC}} = (\\text{ISC}_{\\text{\\ final}} \\geq \\text{lim}_{\\text{ISC}}(\\text{camada})) ? 1 : 0",
      formula_expr:
        "camada == \"base\" ? (isc_final >= lim_isc_base_min ? 1 : 0) : (camada == \"sub_base\" ? (isc_final >= lim_isc_sub_base_min ? 1 : 0) : (camada == \"reforco\" ? (isc_final >= lim_isc_reforco_min ? 1 : 0) : (camada == \"aterro_camada_final\" ? (isc_final >= lim_isc_aterro_camada_final_min ? 1 : 0) : (camada == \"aterro_corpo\" ? (isc_final >= lim_isc_aterro_corpo_min ? 1 : 0) : camada_sem_limite))))",
      vars: [
        { campo: "isc_final", descricao: "ISC final pela curva (%)" },
        { campo: "camada", descricao: "Camada a que o material se destina" },
        { campo: "lim_isc_aterro_corpo_min", descricao: "ISC mínimo — aterro, corpo (%)" },
        { campo: "lim_isc_aterro_camada_final_min", descricao: "ISC mínimo — aterro, camada final (%)" },
        { campo: "lim_isc_reforco_min", descricao: "ISC mínimo — reforço do subleito (%)" },
        { campo: "lim_isc_sub_base_min", descricao: "ISC mínimo — sub-base (%)" },
        { campo: "lim_isc_base_min", descricao: "ISC mínimo — base (%)" },
      ],
      norma: "DNIT 172/2016-ME §8.2 · limite por camada (limite_aceite isc_expansao, política do cliente)",
      nota:
        "SPECS §Qualidade-Formulas-R3 §4 (Ruling R3-10): o limite vem do " +
        "limite_aceite tipo isc_expansao da obra, achatado em lim_isc_{camada}_min " +
        "(lib/limite_aceite/ficha_gates.ts); defaults aterro 2 % (DNIT " +
        "108/2009-ES), reforço e sub-base 20 % (DNIT 138/2010-ES, DNIT " +
        "139/2010-ES; política do cliente, solos 03/solos 05), base 60 % (DNIT 141/2022-ES). " +
        "Sem camada ou sem limite → null, nunca aprovação; camada_sem_limite " +
        "é variável inexistente usada como null (o literal null do avaliador " +
        "vira NaN). Corrigido em 2026-10 (T-187) — antes: isc_cbr_media >= 60 " +
        "? 1 : 0, limite de 60 % sem fonte normativa nem contratual (norma " +
        "citada: limite contratual (sem fonte normativa) · método DNIT " +
        "172/2016-ME §7.3/§8.2).",
    },
    {
      id: "isc_expansao_status",
      output: "isc_expansao_status",
      formula_tex:
        "\\text{\\ status}_{\\text{Exp}} = (\\text{Exp}_{\\text{\\ final}} \\leq \\text{lim}_{\\text{Exp}}(\\text{camada})) ? 1 : 0",
      formula_expr:
        "camada == \"base\" ? (isc_expansao_final <= lim_exp_base_max ? 1 : 0) : (camada == \"sub_base\" ? (isc_expansao_final <= lim_exp_sub_base_max ? 1 : 0) : (camada == \"reforco\" ? (isc_expansao_final <= lim_exp_reforco_max ? 1 : 0) : (camada == \"aterro_camada_final\" ? (isc_expansao_final <= lim_exp_aterro_camada_final_max ? 1 : 0) : (camada == \"aterro_corpo\" ? (isc_expansao_final <= lim_exp_aterro_corpo_max ? 1 : 0) : camada_sem_limite))))",
      vars: [
        { campo: "isc_expansao_final", descricao: "Expansão final pela curva (%)" },
        { campo: "camada", descricao: "Camada a que o material se destina" },
        { campo: "lim_exp_aterro_corpo_max", descricao: "Expansão máxima — aterro, corpo (%)" },
        { campo: "lim_exp_aterro_camada_final_max", descricao: "Expansão máxima — aterro, camada final (%)" },
        { campo: "lim_exp_reforco_max", descricao: "Expansão máxima — reforço do subleito (%)" },
        { campo: "lim_exp_sub_base_max", descricao: "Expansão máxima — sub-base (%)" },
        { campo: "lim_exp_base_max", descricao: "Expansão máxima — base (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · limite por camada (limite_aceite isc_expansao, política do cliente)",
      nota:
        "SPECS §Qualidade-Formulas-R3 §4: limite lim_exp_{camada}_max do " +
        "limite_aceite isc_expansao; defaults aterro corpo 4 % e camada final " +
        "2 % (DNIT 108/2009-ES §4.1-§4.2), reforço e sub-base 1 % (DNIT " +
        "138/2010-ES, DNIT 139/2010-ES), base 0,5 % (DNIT 141/2022-ES). Sem " +
        "camada ou sem limite → null. Corrigido em 2026-10 (T-187) — antes: " +
        "isc_expansao_media <= 2.0 ? 1 : 0, limite de 2,0 % sem fonte " +
        "normativa nem contratual.",
    },
    {
      id: "exp_p1_status",
      output: "exp_p1_status",
      formula_tex: "\\text{\\ status}_{\\text{Exp},1} = (\\text{Exp}_{1} \\leq \\text{lim}_{\\text{Exp}}(\\text{camada})) ? 1 : 0",
      formula_expr:
        "camada == \"base\" ? (exp_p1_pct <= lim_exp_base_max ? 1 : 0) : (camada == \"sub_base\" ? (exp_p1_pct <= lim_exp_sub_base_max ? 1 : 0) : (camada == \"reforco\" ? (exp_p1_pct <= lim_exp_reforco_max ? 1 : 0) : (camada == \"aterro_camada_final\" ? (exp_p1_pct <= lim_exp_aterro_camada_final_max ? 1 : 0) : (camada == \"aterro_corpo\" ? (exp_p1_pct <= lim_exp_aterro_corpo_max ? 1 : 0) : camada_sem_limite))))",
      vars: [
        { campo: "exp_p1_pct", descricao: "Expansão do ponto 1 (%)" },
        { campo: "camada", descricao: "Camada a que o material se destina" },
        { campo: "lim_exp_aterro_corpo_max", descricao: "Expansão máxima — aterro, corpo (%)" },
        { campo: "lim_exp_aterro_camada_final_max", descricao: "Expansão máxima — aterro, camada final (%)" },
        { campo: "lim_exp_reforco_max", descricao: "Expansão máxima — reforço do subleito (%)" },
        { campo: "lim_exp_sub_base_max", descricao: "Expansão máxima — sub-base (%)" },
        { campo: "lim_exp_base_max", descricao: "Expansão máxima — base (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · limite por camada (limite_aceite isc_expansao, política do cliente)",
      nota:
        "Expansão do CP do ponto 1 contra o mesmo limite da camada usado em " +
        "isc_expansao_status (informativo por ponto; o gate é a expansão " +
        "final). Sem camada ou sem limite → null. Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_status = exp_A_pct <= 2.0 ? 1 : 0 (CPs A/B/C, " +
        "limite de 2,0 % sem fonte normativa).",
    },
    {
      id: "exp_p2_status",
      output: "exp_p2_status",
      formula_tex: "\\text{\\ status}_{\\text{Exp},2} = (\\text{Exp}_{2} \\leq \\text{lim}_{\\text{Exp}}(\\text{camada})) ? 1 : 0",
      formula_expr:
        "camada == \"base\" ? (exp_p2_pct <= lim_exp_base_max ? 1 : 0) : (camada == \"sub_base\" ? (exp_p2_pct <= lim_exp_sub_base_max ? 1 : 0) : (camada == \"reforco\" ? (exp_p2_pct <= lim_exp_reforco_max ? 1 : 0) : (camada == \"aterro_camada_final\" ? (exp_p2_pct <= lim_exp_aterro_camada_final_max ? 1 : 0) : (camada == \"aterro_corpo\" ? (exp_p2_pct <= lim_exp_aterro_corpo_max ? 1 : 0) : camada_sem_limite))))",
      vars: [
        { campo: "exp_p2_pct", descricao: "Expansão do ponto 2 (%)" },
        { campo: "camada", descricao: "Camada a que o material se destina" },
        { campo: "lim_exp_aterro_corpo_max", descricao: "Expansão máxima — aterro, corpo (%)" },
        { campo: "lim_exp_aterro_camada_final_max", descricao: "Expansão máxima — aterro, camada final (%)" },
        { campo: "lim_exp_reforco_max", descricao: "Expansão máxima — reforço do subleito (%)" },
        { campo: "lim_exp_sub_base_max", descricao: "Expansão máxima — sub-base (%)" },
        { campo: "lim_exp_base_max", descricao: "Expansão máxima — base (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · limite por camada (limite_aceite isc_expansao, política do cliente)",
      nota:
        "Expansão do CP do ponto 2 contra o mesmo limite da camada usado em " +
        "isc_expansao_status (informativo por ponto; o gate é a expansão " +
        "final). Sem camada ou sem limite → null. Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_status = exp_A_pct <= 2.0 ? 1 : 0 (CPs A/B/C, " +
        "limite de 2,0 % sem fonte normativa).",
    },
    {
      id: "exp_p3_status",
      output: "exp_p3_status",
      formula_tex: "\\text{\\ status}_{\\text{Exp},3} = (\\text{Exp}_{3} \\leq \\text{lim}_{\\text{Exp}}(\\text{camada})) ? 1 : 0",
      formula_expr:
        "camada == \"base\" ? (exp_p3_pct <= lim_exp_base_max ? 1 : 0) : (camada == \"sub_base\" ? (exp_p3_pct <= lim_exp_sub_base_max ? 1 : 0) : (camada == \"reforco\" ? (exp_p3_pct <= lim_exp_reforco_max ? 1 : 0) : (camada == \"aterro_camada_final\" ? (exp_p3_pct <= lim_exp_aterro_camada_final_max ? 1 : 0) : (camada == \"aterro_corpo\" ? (exp_p3_pct <= lim_exp_aterro_corpo_max ? 1 : 0) : camada_sem_limite))))",
      vars: [
        { campo: "exp_p3_pct", descricao: "Expansão do ponto 3 (%)" },
        { campo: "camada", descricao: "Camada a que o material se destina" },
        { campo: "lim_exp_aterro_corpo_max", descricao: "Expansão máxima — aterro, corpo (%)" },
        { campo: "lim_exp_aterro_camada_final_max", descricao: "Expansão máxima — aterro, camada final (%)" },
        { campo: "lim_exp_reforco_max", descricao: "Expansão máxima — reforço do subleito (%)" },
        { campo: "lim_exp_sub_base_max", descricao: "Expansão máxima — sub-base (%)" },
        { campo: "lim_exp_base_max", descricao: "Expansão máxima — base (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · limite por camada (limite_aceite isc_expansao, política do cliente)",
      nota:
        "Expansão do CP do ponto 3 contra o mesmo limite da camada usado em " +
        "isc_expansao_status (informativo por ponto; o gate é a expansão " +
        "final). Sem camada ou sem limite → null. Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_status = exp_A_pct <= 2.0 ? 1 : 0 (CPs A/B/C, " +
        "limite de 2,0 % sem fonte normativa).",
    },
    {
      id: "exp_p4_status",
      output: "exp_p4_status",
      formula_tex: "\\text{\\ status}_{\\text{Exp},4} = (\\text{Exp}_{4} \\leq \\text{lim}_{\\text{Exp}}(\\text{camada})) ? 1 : 0",
      formula_expr:
        "camada == \"base\" ? (exp_p4_pct <= lim_exp_base_max ? 1 : 0) : (camada == \"sub_base\" ? (exp_p4_pct <= lim_exp_sub_base_max ? 1 : 0) : (camada == \"reforco\" ? (exp_p4_pct <= lim_exp_reforco_max ? 1 : 0) : (camada == \"aterro_camada_final\" ? (exp_p4_pct <= lim_exp_aterro_camada_final_max ? 1 : 0) : (camada == \"aterro_corpo\" ? (exp_p4_pct <= lim_exp_aterro_corpo_max ? 1 : 0) : camada_sem_limite))))",
      vars: [
        { campo: "exp_p4_pct", descricao: "Expansão do ponto 4 (%)" },
        { campo: "camada", descricao: "Camada a que o material se destina" },
        { campo: "lim_exp_aterro_corpo_max", descricao: "Expansão máxima — aterro, corpo (%)" },
        { campo: "lim_exp_aterro_camada_final_max", descricao: "Expansão máxima — aterro, camada final (%)" },
        { campo: "lim_exp_reforco_max", descricao: "Expansão máxima — reforço do subleito (%)" },
        { campo: "lim_exp_sub_base_max", descricao: "Expansão máxima — sub-base (%)" },
        { campo: "lim_exp_base_max", descricao: "Expansão máxima — base (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · limite por camada (limite_aceite isc_expansao, política do cliente)",
      nota:
        "Expansão do CP do ponto 4 contra o mesmo limite da camada usado em " +
        "isc_expansao_status (informativo por ponto; o gate é a expansão " +
        "final). Sem camada ou sem limite → null. Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_status = exp_A_pct <= 2.0 ? 1 : 0 (CPs A/B/C, " +
        "limite de 2,0 % sem fonte normativa).",
    },
    {
      id: "exp_p5_status",
      output: "exp_p5_status",
      formula_tex: "\\text{\\ status}_{\\text{Exp},5} = (\\text{Exp}_{5} \\leq \\text{lim}_{\\text{Exp}}(\\text{camada})) ? 1 : 0",
      formula_expr:
        "camada == \"base\" ? (exp_p5_pct <= lim_exp_base_max ? 1 : 0) : (camada == \"sub_base\" ? (exp_p5_pct <= lim_exp_sub_base_max ? 1 : 0) : (camada == \"reforco\" ? (exp_p5_pct <= lim_exp_reforco_max ? 1 : 0) : (camada == \"aterro_camada_final\" ? (exp_p5_pct <= lim_exp_aterro_camada_final_max ? 1 : 0) : (camada == \"aterro_corpo\" ? (exp_p5_pct <= lim_exp_aterro_corpo_max ? 1 : 0) : camada_sem_limite))))",
      vars: [
        { campo: "exp_p5_pct", descricao: "Expansão do ponto 5 (%)" },
        { campo: "camada", descricao: "Camada a que o material se destina" },
        { campo: "lim_exp_aterro_corpo_max", descricao: "Expansão máxima — aterro, corpo (%)" },
        { campo: "lim_exp_aterro_camada_final_max", descricao: "Expansão máxima — aterro, camada final (%)" },
        { campo: "lim_exp_reforco_max", descricao: "Expansão máxima — reforço do subleito (%)" },
        { campo: "lim_exp_sub_base_max", descricao: "Expansão máxima — sub-base (%)" },
        { campo: "lim_exp_base_max", descricao: "Expansão máxima — base (%)" },
      ],
      norma: "DNIT 172/2016-ME §7.2 · limite por camada (limite_aceite isc_expansao, política do cliente)",
      nota:
        "Expansão do CP do ponto 5 contra o mesmo limite da camada usado em " +
        "isc_expansao_status (informativo por ponto; o gate é a expansão " +
        "final). Sem camada ou sem limite → null. Corrigido em 2026-10 " +
        "(T-187) — antes: exp_A_status = exp_A_pct <= 2.0 ? 1 : 0 (CPs A/B/C, " +
        "limite de 2,0 % sem fonte normativa).",
    },

    // --- Validação global (1) ---
    {
      id: "isc_valida_global",
      output: "isc_valida_global",
      formula_tex:
        "\\text{\\ valida}_{\\text{\\ global}} = (\\text{curva\\_com\\_pico} = 1 \\wedge \\text{ISC}_{\\text{\\ final}} > 0 \\wedge \\text{Exp}_{\\text{\\ final}} \\in [0, 10]) ? 1 : 0",
      formula_expr:
        "comp_curva_com_pico == 1 && isc_final > 0 && isc_expansao_final >= 0 && isc_expansao_final <= 10 ? 1 : 0",
      vars: [
        { campo: "comp_curva_com_pico", descricao: "Curva com ramo ascendente e descendente (0/1)" },
        { campo: "isc_final", descricao: "ISC final pela curva (%)" },
        { campo: "isc_expansao_final", descricao: "Expansão final pela curva (%)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Indicador interno (não normativo): curva com pico (sem ele a umidade " +
        "ótima não está delimitada — DNIT 164/2013-ME §5.4, §8.2 — e o ISC " +
        "final da DNIT 172/2016-ME §8.2 não tem ordenada confiável), ISC final " +
        "> 0 e expansão final entre 0 e 10 %. Plausibilidade, não aceitação. " +
        "Corrigido em 2026-10 (T-187) — antes: isc_cbr_media > 0 && " +
        "isc_expansao_media >= 0 && isc_expansao_media <= 10 ? 1 : 0.",
    },
  ],

  // --------------------------------------------------------------------------
  // ABAS (T-40.B Phase 2b)
  // --------------------------------------------------------------------------
  // 2 abas: compactação (DNIT 164/2013-ME) e ISC/expansão (DNIT 172/2016-ME):
  //   Aba 1 "Compactação" — 5 pontos Proctor + identificação + curva ótimo
  //   Aba 2 "ISC/CBR/Expansão" — 5 CPs da curva imersos + ISC/expansão finais
  //
  // Campos de identificação comuns (procedencia, furo, etc.) aparecem em AMBAS
  // as abas — modelo Excel: cada aba é autocontida para o operador não precisar
  // saltar entre abas para checar origem da amostra.
  // --------------------------------------------------------------------------

  abas: [
    {
      id: "compactacao",
      label: "Compactação",
      campos: [
        // Identificação comum (também na Aba 2).
        "procedencia",
        "furo",
        "profundidade_m",
        "material",
        "pct_retido_4",
        "camada",
        "energia",
        "num_golpes",
        "volume_cilindro",
        // resultado_bruto (entradas Proctor).
        "comp_solo_umido_p1",
        "comp_solo_umido_p2",
        "comp_solo_umido_p3",
        "comp_solo_umido_p4",
        "comp_solo_umido_p5",
        "comp_solo_seco_p1",
        "comp_solo_seco_p2",
        "comp_solo_seco_p3",
        "comp_solo_seco_p4",
        "comp_solo_seco_p5",
        "comp_capsula2_umido_p1",
        "comp_capsula2_umido_p2",
        "comp_capsula2_umido_p3",
        "comp_capsula2_umido_p4",
        "comp_capsula2_umido_p5",
        "comp_capsula2_seco_p1",
        "comp_capsula2_seco_p2",
        "comp_capsula2_seco_p3",
        "comp_capsula2_seco_p4",
        "comp_capsula2_seco_p5",
        "comp_massa_compactada_p1",
        "comp_massa_compactada_p2",
        "comp_massa_compactada_p3",
        "comp_massa_compactada_p4",
        "comp_massa_compactada_p5",
        // formula_output Compactação (37 fórmulas).
        "comp_agua_p1",
        "comp_agua_p2",
        "comp_agua_p3",
        "comp_agua_p4",
        "comp_agua_p5",
        "comp_umidade_p1",
        "comp_umidade_p2",
        "comp_umidade_p3",
        "comp_umidade_p4",
        "comp_umidade_p5",
        "comp_densidade_umida_p1",
        "comp_densidade_umida_p2",
        "comp_densidade_umida_p3",
        "comp_densidade_umida_p4",
        "comp_densidade_umida_p5",
        "comp_densidade_seca_p1",
        "comp_densidade_seca_p2",
        "comp_densidade_seca_p3",
        "comp_densidade_seca_p4",
        "comp_densidade_seca_p5",
        "comp_umidade_media",
        "comp_umidade_min",
        "comp_umidade_max",
        "comp_umidade_range",
        "comp_umidade_stddev",
        "comp_densidade_seca_media",
        "comp_densidade_seca_min",
        "comp_densidade_seca_max",
        "comp_densidade_seca_range",
        "comp_densidade_seca_stddev",
        "comp_densidade_otima",
        "comp_umidade_otima",
        "comp_delta_densidade_otima",
        "comp_ponto_otimo_idx",
        "comp_curva_com_pico",
        "comp_valida_curva",
        "comp_status_otima",
      ],
    },
    {
      id: "isc_cbr_expansao",
      label: "ISC/CBR/Expansão",
      campos: [
        // Identificação comum (também na Aba 1).
        "procedencia",
        "furo",
        "profundidade_m",
        "material",
        "pct_retido_4",
        "camada",
        // Atributos CBR.
        "cbr_carga_padrao_254",
        "cbr_carga_padrao_508",
        // resultado_bruto ISC/expansão (p1..p5 = pontos da curva).
        "cbr_carga_p1_254",
        "cbr_carga_p2_254",
        "cbr_carga_p3_254",
        "cbr_carga_p4_254",
        "cbr_carga_p5_254",
        "cbr_carga_p1_508",
        "cbr_carga_p2_508",
        "cbr_carga_p3_508",
        "cbr_carga_p4_508",
        "cbr_carga_p5_508",
        "cbr_carga_corr_p1_254",
        "cbr_carga_corr_p2_254",
        "cbr_carga_corr_p3_254",
        "cbr_carga_corr_p4_254",
        "cbr_carga_corr_p5_254",
        "cbr_carga_corr_p1_508",
        "cbr_carga_corr_p2_508",
        "cbr_carga_corr_p3_508",
        "cbr_carga_corr_p4_508",
        "cbr_carga_corr_p5_508",
        "cbr_massa_umida_p1",
        "cbr_massa_umida_p2",
        "cbr_massa_umida_p3",
        "cbr_massa_umida_p4",
        "cbr_massa_umida_p5",
        "exp_leitura_inicial_p1",
        "exp_leitura_inicial_p2",
        "exp_leitura_inicial_p3",
        "exp_leitura_inicial_p4",
        "exp_leitura_inicial_p5",
        "exp_leitura_final_p1",
        "exp_leitura_final_p2",
        "exp_leitura_final_p3",
        "exp_leitura_final_p4",
        "exp_leitura_final_p5",
        "cbr_volume_cp",
        "exp_altura_cp",
        // formula_output por ponto (6 × 5).
        "cbr_p1_254",
        "cbr_p1_508",
        "cbr_p1_final",
        "exp_p1_delta_mm",
        "exp_p1_pct",
        "isc_densidade_imersao_p1",
        "cbr_p2_254",
        "cbr_p2_508",
        "cbr_p2_final",
        "exp_p2_delta_mm",
        "exp_p2_pct",
        "isc_densidade_imersao_p2",
        "cbr_p3_254",
        "cbr_p3_508",
        "cbr_p3_final",
        "exp_p3_delta_mm",
        "exp_p3_pct",
        "isc_densidade_imersao_p3",
        "cbr_p4_254",
        "cbr_p4_508",
        "cbr_p4_final",
        "exp_p4_delta_mm",
        "exp_p4_pct",
        "isc_densidade_imersao_p4",
        "cbr_p5_254",
        "cbr_p5_508",
        "cbr_p5_final",
        "exp_p5_delta_mm",
        "exp_p5_pct",
        "isc_densidade_imersao_p5",
        // formula_output ISC/expansão finais, estatísticas e status (19).
        "isc_final",
        "isc_expansao_final",
        "isc_cbr_max",
        "isc_cbr_min",
        "isc_cbr_range",
        "isc_cbr_stddev",
        "isc_expansao_max",
        "isc_expansao_min",
        "isc_expansao_range",
        "isc_densidade_imersao_media",
        "isc_cbr_classificacao",
        "isc_cbr_status_contrato",
        "isc_expansao_status",
        "exp_p1_status",
        "exp_p2_status",
        "exp_p3_status",
        "exp_p4_status",
        "exp_p5_status",
        "isc_valida_global",
      ],
    },
  ],

  // --------------------------------------------------------------------------
  // OUTPUTS_PRINCIPAIS (T-40.B Phase 2b)
  // --------------------------------------------------------------------------
  // Sidebar direita mostra estes campos com StatusBadge (✓/⚠/✗). Seleção
  // reflete os indicadores contratualmente relevantes — demais outputs
  // permanecem visíveis na grade.
  // --------------------------------------------------------------------------

  outputs_principais: [
    "comp_densidade_otima", // Densidade seca máxima (cross-aba chain).
    "comp_umidade_otima", // Umidade ótima — abscissa do ISC final.
    "comp_curva_com_pico", // Indicador: curva com ramo ascendente e descendente.
    "isc_final", // ISC final na umidade ótima (DNIT 172/2016-ME §8.2).
    "isc_expansao_final", // Expansão final na umidade ótima (Ruling R3-1).
    "isc_cbr_status_contrato", // ISC ≥ limite da camada.
    "isc_expansao_status", // Expansão ≤ limite da camada.
  ],
});
