/**
 * FE22 — Compactação por Sonda Rotativa (T-40.NN.1).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §3 (R4) e §12.
 *
 * Método alternativo de controle de compactação de campo: crava-se uma
 * sonda rotativa (cilindro) na camada compactada e extrai-se uma amostra
 * indeformada cuja densidade (Gmb) é medida em laboratório. O Grau de
 * Compactação (GC) compara a Gmb do testemunho com a Gmb de projeto
 * (dosagem) — indicador contratual compulsório (R4). Os vazios de campo
 * saem contra o Gmm (FE34). SPECS §Qualidade-Formulas-R3 §3.
 *
 * Faz parte do Wave 1 (7 FEs críticos). Família `misturas_asfalticas`,
 * etapa `aplicacao` (controle de pista).
 *
 * Normas principais:
 *   - DNIT 428/2022-ME — Gmb do testemunho extraído por sonda rotativa
 *     (ASTM D5361); substitui DNER-ME 164/94 (norma anterior)
 *   - DNIT 031/2024-ES §7.3.1 — GC 97 % a 100 % da Gmb de projeto;
 *     §7.3.2 — espessura ± 5 % (política do cliente, asfalto 14/15)
 *
 * **11 fórmulas** (deduzidas do protocolo clássico + T-187):
 *
 *   #1 densidade_campo_umida   = (m_cheio - m_vazio) / V_cilindro
 *                                (massa úmida do cilindro extraído / volume)
 *   #2 densidade_campo_seca    = ρ_umida / (1 + umidade/100)
 *                                (correção para umidade do material)
 *   #3 gc_pct                  = (ρ_seca / Gmb_projeto) * 100
 *                                Grau de Compactação — R4 compulsório FP
 *   #4 vazios_pct              = (1 - ρ_seca / Gmm) * 100
 *                                Vazios de campo (DNIT 428/2022-ME §7.4 Eq. 12)
 *   #5 gc_status               = lim_meta_gc_min <= GC <= 100 ? 1 : 0
 *   #6 massa_material_liquida  = m_cheio - m_vazio
 *                                (massa do material contido no cilindro)
 *   #7 espessura_desvio_pct    = (e_cp - e_projeto) / e_projeto * 100
 *   #8 espessura_status        = |desvio| <= lim_tol_espessura_pct ? 1 : 0
 *   #9 cp_absorcao_pct         = 100 (SSD - ar) / (SSD - imersa)
 *                                (DNIT 428/2022-ME §6.1.4 Eq. 1)
 *   #10 cp_absorcao_status     = absorção <= 2 % ? 1 : 0
 *
 * **Nota técnica:** as fórmulas deduzidas não substituem revisão por
 * engenheiro de pavimentos. Hipóteses documentadas em cada `nota`.
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";
import { ATRIBUTOS_GMM } from "./_gmm";

// ----------------------------------------------------------------------------
// Catálogo FE22 — const única exportada
// ----------------------------------------------------------------------------

export const FE22_SONDA_ROTATIVA: FichaSpec = comFaixas({
  fe_code: "FE22",
  familia: "misturas_asfalticas",
  titulo: "Compactação por Sonda Rotativa",
  norma_principal:
    "DNIT 428/2022-ME (testemunho por sonda rotativa, ASTM D5361) + DNIT " +
    "031/2024-ES §7.3.1–7.3.2",
  descricao_brief:
    "Controle de compactação por testemunho extraído com sonda rotativa (ASTM " +
    "D5361): Gmb pela DNIT 428/2022-ME; GC contra a Gmb de projeto e vazios " +
    "contra o Gmm (FE34) — DNIT 031/2024-ES §7.3.1; política do cliente, asfalto 14/15. 10 " +
    "fórmulas: densidade úmida/seca, GC (Gmb de projeto) e status, vazios e status, massa " +
    "líquida, desvio de espessura e status, absorção do CP e status.",
  regras_r: ["R4"],
  outputs_principais: [
    "gc_pct",
    "gc_status",
    "vazios_pct",
    "vv_status",
    "espessura_status",
    "cp_absorcao_status",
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
        { value: "CBUQ", label: "CBUQ" },
        { value: "PMQ", label: "PMQ" },
        { value: "MICRO", label: "Microrrevestimento" },
        { value: "OUTRO", label: "Outra" },
      ],
    },
    {
      name: "estaca_referencia",
      label: "Estaca de referência",
      tipo: "text",
      required: true,
      placeholder: "Ex.: 120+50 lado direito",
      tooltip:
        "Localização na pista (estaca + offset). Necessário para " +
        "rastreabilidade espacial.",
    },
    {
      name: "tipo_sonda",
      label: "Tipo de sonda",
      tipo: "select",
      required: true,
      default: "ROTATIVA_150",
      options: [
        {
          value: "ROTATIVA_150",
          label: "Sonda rotativa 150mm",
          tooltip: "CP de ≈ 150 mm de diâmetro (DNIT 428/2022-ME §4.1: balança ≥ 5 kg).",
        },
        {
          value: "ROTATIVA_100",
          label: "Sonda rotativa 100mm",
          tooltip: "Variante menor para camadas finas.",
        },
      ],
    },
    {
      name: "metodo_gc",
      label: "Método de densidade",
      tipo: "select",
      required: true,
      default: "CP_EXTRAIDO",
      options: [
        {
          value: "CILINDRO",
          label: "Cilindro de extração",
          tooltip:
            "Método legado (massa do cilindro ÷ volume do cilindro). Não previsto na " +
            "DNIT 031/2024-ES nem na DNIT 428/2022-ME; a política do cliente, asfalto 14 proíbe anéis. " +
            "Só para leitura de fichas antigas.",
        },
        {
          value: "CP_EXTRAIDO",
          label: "CP extraído (D2726)",
          tooltip:
            "Testemunho extraído por sonda rotativa (ASTM D5361) — Gmb = A/(C−B), " +
            "DNIT 428/2022-ME §7.1 Eq. 6 (equivalente ASTM D2726).",
        },
      ],
      tooltip:
        "Define o conjunto de fórmulas de densidade. Default CP extraído " +
        "(DNIT 031/2024-ES §7.3.1). Sem método gravado a ficha não calcula " +
        "densidade nem GC — selecione o método.",
    },
    ...ATRIBUTOS_GMM,
  ],
  resultado_bruto: [
    {
      name: "massa_cilindro_vazio",
      label: "Massa do cilindro vazio (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip: "Massa do cilindro de extração vazio (tara).",
    },
    {
      name: "massa_cilindro_cheio",
      label: "Massa do cilindro cheio (g)",
      tipo: "number",
      required: true,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip:
        "Massa do cilindro contendo a amostra indeformada extraída da pista.",
    },
    {
      name: "volume_cilindro",
      label: "Volume do cilindro (cm³)",
      tipo: "number",
      required: true,
      min: 0,
      max: 10000,
      decimals: 1,
      tooltip:
        "Volume interno do cilindro de extração. Sonda 150mm ≈ 1767 cm³ " +
        "(altura 100mm); 100mm ≈ 785 cm³.",
    },
    {
      name: "umidade_material_pct",
      label: "Umidade do material (%)",
      tipo: "number",
      required: true,
      default: 0,
      min: 0,
      max: 30,
      decimals: 2,
      tooltip:
        "Teor de umidade da amostra (estufa 105°C). Mistura asfáltica " +
        "usinada a quente geralmente ~0-2% (residual).",
    },
    {
      name: "cp_massa_ar",
      label: "CP extraído — massa ao ar (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip:
        "Método CP_EXTRAIDO : massa seca ao ar do corpo " +
        "de prova extraído da pista.",
    },
    {
      name: "cp_massa_imersa",
      label: "CP extraído — massa imersa (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip:
        "Método CP_EXTRAIDO : massa do CP imerso em água.",
    },
    {
      name: "cp_massa_ssd",
      label: "CP extraído — massa SSD (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip:
        "Método CP_EXTRAIDO : massa saturada superfície " +
        "seca do CP.",
    },
    {
      name: "densidade_maxima_teorica_gmm",
      label: "Densidade máx teórica — Gmm (FE34)",
      tipo: "number",
      required: true,
      min: 1.5,
      max: 3.0,
      decimals: 3,
      tooltip: "Gmm (FE34, DNIT 427/2020-ME) — usado para os vazios de campo.",
    },
    {
      name: "gmb_projeto",
      label: "Gmb de projeto (dosagem)",
      tipo: "number",
      required: true,
      min: 1.5,
      max: 3.0,
      decimals: 3,
      tooltip: "Gmb do corpo de prova da dosagem — denominador do GC (DNIT 031/2024-ES §7.3.1).",
      tooltip_long:
        "Densidade aparente do corpo de prova moldado na dosagem (Marshall). GC = Gmb do " +
        "testemunho ÷ Gmb de projeto × 100 (DNIT 031/2024-ES §7.3.1 Eq. 1; Gmb pela " +
        "DNIT 428/2022-ME). Sem este valor o GC e o status não são calculados. " +
        "SPECS §Qualidade-Formulas-R3 §3.",
    },
    {
      name: "temperatura_material",
      label: "Temperatura do material no campo (°C)",
      tipo: "number",
      required: false,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip:
        "Temperatura da camada no momento da extração (controle de " +
        "compactabilidade).",
    },
    {
      name: "n_golpes",
      label: "Número de golpes (rolagem)",
      tipo: "number",
      required: false,
      min: 0,
      max: 50,
      decimals: 0,
      tooltip:
        "Contagem de passadas do rolo compactador antes da extração.",
    },
    {
      name: "altura_camada",
      label: "Altura da camada compactada (cm)",
      tipo: "number",
      required: false,
      min: 0,
      max: 50,
      decimals: 1,
      tooltip:
        "Espessura de projeto da camada (cm) — base da tolerância de ± 5 % (DNIT " +
        "031/2024-ES §7.3.2; política do cliente, asfalto 15).",
    },
    {
      name: "espessura_cp_cm",
      label: "Espessura do testemunho (cm)",
      tipo: "number",
      required: false,
      min: 0,
      max: 50,
      decimals: 2,
      tooltip: "Média de 4 leituras da altura do testemunho (DNIT 031/2024-ES §7.3.2).",
    },
  ],
  formulas: [
    // #1 — Densidade de campo úmida (método híbrido)
    //
    // CP_EXTRAIDO: Gmb = m_ar / (m_ssd - m_imersa)  [D2726]
    // CILINDRO: ρ_umida = (m_cheio - m_vazio) / V_cilindro
    {
      id: "FE22_dens_campo_umida",
      output: "densidade_campo_umida",
      formula_tex:
        "\\rho = \\begin{cases} \\frac{m_{ar}}{m_{ssd} - m_{imersa}} & \\text{CP extraído} \\\\ \\frac{m_{cheio} - m_{vazio}}{V_{cil}} & \\text{Cilindro} \\end{cases}",
      formula_expr:
        'metodo_gc == "CP_EXTRAIDO" ? cp_massa_ar / (cp_massa_ssd - cp_massa_imersa) : (massa_cilindro_cheio - massa_cilindro_vazio) / volume_cilindro',
      vars: [
        { campo: "metodo_gc", descricao: "Método (CILINDRO/CP_EXTRAIDO)" },
        { campo: "cp_massa_ar", descricao: "CP massa ao ar (g)" },
        { campo: "cp_massa_imersa", descricao: "CP massa imersa (g)" },
        { campo: "cp_massa_ssd", descricao: "CP massa SSD (g)" },
        { campo: "massa_cilindro_cheio", descricao: "Massa cilindro cheio (g)" },
        { campo: "massa_cilindro_vazio", descricao: "Massa cilindro vazio (g)" },
        { campo: "volume_cilindro", descricao: "Volume cilindro (cm³)" },
      ],
      norma: "DNIT 428/2022-ME §7.1 Eq. 6",
      nota:
        "Substitui DNER-ME 164/94 / ASTM D2726 (norma anterior). " +
        "CP extraído: Gmb = A/(C−B) (adimensional), válido para Vv " +
        "< 10 % e absorção ≤ 2 %. Ramo cilindro: legado não normativo. A citação " +
        "'DNER-ME 164/94' não corresponde a nenhum método de " +
        "ensaio do catálogo DNIT (DNER-PRO 164/94 trata de calibração de medidores " +
        "de irregularidade).",
    },
    // #2 — Densidade de campo seca (correção só no método cilindro)
    //
    // CP_EXTRAIDO: CBUQ pesado direto (sem correção de umidade)
    // CILINDRO: ρ_seca = ρ_umida / (1 + umidade/100)
    {
      id: "FE22_dens_campo_seca",
      output: "densidade_campo_seca",
      formula_tex:
        "\\rho_{seca} = \\begin{cases} \\rho_{CP} & \\text{CP extraído} \\\\ \\frac{\\rho_{umida}}{1 + w/100} & \\text{Cilindro} \\end{cases}",
      formula_expr:
        'metodo_gc == "CP_EXTRAIDO" ? densidade_campo_umida : densidade_campo_umida / (1 + umidade_material_pct / 100)',
      vars: [
        { campo: "metodo_gc", descricao: "Método (CILINDRO/CP_EXTRAIDO)" },
        { campo: "densidade_campo_umida", descricao: "Densidade (#1)" },
        { campo: "umidade_material_pct", descricao: "Umidade do material (%)" },
      ],
      norma: "DNIT 428/2022-ME §6.1.1.2",
      nota:
        "Substitui DNER-ME 164/94 (norma anterior). CP extraído: a massa " +
        "A já é seca (constância de massa a (25 ± 1) °C, §6.1.1.2), por isso não há " +
        "correção de umidade. Ramo cilindro (÷ (1 + w)): legado não normativo.",
    },
    // #3 — Grau de Compactação (%) — R4 compulsório
    //
    // GC = (Gmb campo / Gmb de projeto) * 100 (DNIT 031/2024-ES §7.3.1 Eq. 1)
    // SPECS §Qualidade-Formulas-R3 §3
    {
      id: "FE22_gc_pct",
      output: "gc_pct",
      formula_tex:
        "GC = \\frac{G_{mb,campo}}{G_{mb,projeto}} \\times 100",
      formula_expr: "densidade_campo_seca / gmb_projeto * 100",
      vars: [
        { campo: "densidade_campo_seca", descricao: "Gmb de campo (#2)" },
        { campo: "gmb_projeto", descricao: "Gmb de projeto (dosagem)" },
      ],
      norma: "DNIT 031/2024-ES §7.3.1 Eq. 1; política do cliente, asfalto 14",
      nota:
        "GC = Gmb do " +
        "testemunho ÷ Gmb da dosagem × 100 (campo gmb_projeto). Sem gmb_projeto o GC " +
        "sai null. Corrigido em 2026-10 (T-187) — antes: densidade_campo_seca / " +
        "densidade_maxima_teorica_gmm × 100 (sobre o Gmm, que mede vazios).",
    },
    // #4 — Vazios de campo (%)
    //
    // Vv = (1 - Gmb/Gmm) * 100 (DNIT 428/2022-ME §7.4 Eq. 12)
    {
      id: "FE22_vazios_pct",
      output: "vazios_pct",
      formula_tex: "V_v = \\left(1 - \\frac{G_{mb}}{G_{mm}}\\right) \\times 100",
      formula_expr: "(1 - densidade_campo_seca / densidade_maxima_teorica_gmm) * 100",
      vars: [
        { campo: "densidade_campo_seca", descricao: "Gmb de campo" },
        { campo: "densidade_maxima_teorica_gmm", descricao: "Gmm (FE34)" },
      ],
      norma: "DNIT 428/2022-ME §7.4 Eq. 12",
      nota:
        "Substitui DNIT 031/2006-ES (R3 derivado), referência anterior. " +
        "Vazios do testemunho contra o Gmm (DNIT 427/2020-ME, FE34). A DNIT " +
        "031/2024-ES fixa Vv de projeto em 3 % a 5 % (Tab. 4); não há limite de " +
        "Vv de campo. Resolvido na T-187: o GC passou à base Gmb de projeto, " +
        "então 100 − GC deixa de ser Vv; por isso a expressão não depende de gc_pct. " +
        "Corrigido em 2026-10 (T-182) — antes: 100 - gc_gmm_pct.",
    },
    // T-252 — Status do Vv de campo (política do cliente, asfalto 14). A norma não limita o Vv de campo; o limite é configurável
    // (norma: sem limite 0–100 %; corporativo do cliente: 3–8 %). Compara com 1 casa decimal, como o GC.
    {
      id: "FE22_vv_status",
      output: "vv_status",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & V_{v,min} \\leq V_v \\leq V_{v,max} \\\\ 0 & \\text{caso contrário} \\end{cases}",
      formula_expr:
        "round(vazios_pct * 10) / 10 >= lim_vvcampo_min_pct && round(vazios_pct * 10) / 10 <= lim_vvcampo_max_pct ? 1 : 0",
      vars: [
        { campo: "vazios_pct", descricao: "Vazios de campo pela Gmm (#4), arredondado a 1 casa" },
        { campo: "lim_vvcampo_min_pct", descricao: "Vv mínimo configurado (vv_campo; default 0)" },
        { campo: "lim_vvcampo_max_pct", descricao: "Vv máximo configurado (vv_campo; default 100)" },
      ],
      norma: "política do cliente, asfalto 14 (vazios in situ de 3 a 8 % pela Gmm); DNIT 428/2022-ME §7.4 Eq. 12",
      nota:
        "A DNIT 031/2024-ES só fixa o Vv de projeto (3 a 5 %); o 3 a 8 % de campo é da política do cliente " +
        "(CONFERIR na norma). Sem Gmm, o Vv e o status ficam nulos.",
    },
    // #5 — Status: lim_meta_gc_min ≤ GC ≤ 100% (DNIT 031/2024-ES §7.3.1, resultado individual)
    //
    // lim_meta_gc_min (97 por padrão) vem do tipo `meta_gc` via dispatcher
    // (ficha_gates.ts); o teto 100 é da norma. Sem o limite → null.
    {
      id: "FE22_gc_status",
      output: "gc_status",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & GC_{min} \\leq GC \\leq 100\\% \\\\ 0 & \\text{caso contrário} \\end{cases}",
      // T-214 B-04 (DECISÃO-31): compara o GC com 1 casa decimal — o número
      // que o laudo exibe. `round` do _safe_eval só arredonda para inteiro.
      formula_expr:
        "round(gc_pct * 10) / 10 >= lim_meta_gc_min && round(gc_pct * 10) / 10 <= lim_vol_gc_max ? 1 : 0",
      vars: [
        { campo: "gc_pct", descricao: "Grau de Compactação (#3), arredondado a 1 casa" },
        { campo: "lim_meta_gc_min", descricao: "GC mínimo configurado (meta_gc)" },
        { campo: "lim_vol_gc_max", descricao: "GC máximo configurado (grau_compactacao; default 100)" },
      ],
      norma: "DNIT 031/2024-ES §7.3.1 e §7.5; política do cliente, asfalto 14 e asfalto 21",
      nota:
        "Faixa de GC de 97 % " +
        "a 100 %, com GC = Gmbc/Gmbl × 100 (densidade aparente de campo / densidade " +
        "aparente da dosagem; DNIT 031/2024-ES §7.3.1, eq. 1), no mínimo 1 " +
        "determinação a cada 100 m em pontos aleatórios. A norma aceita o segmento " +
        "por controle estatístico bilateral (X̄ − k·s ≥ 97 e X̄ + k·s ≤ 100, k da " +
        "Tab. A1, n ≥ 5; §7.5); este status é o resultado individual do ponto, que " +
        "a política do cliente (asfalto 14/asfalto 21) também usa para abrir RNC. Resolvido na " +
        "T-187: a faixa agora se aplica ao GC sobre a Gmb de projeto (gc_pct); o " +
        "mínimo vem de lim_meta_gc_min (97 por padrão) e o teto vem de lim_vol_gc_max (100 por padrão, DNIT 031 §7.3.1).",
    },
    // #6 — Massa do material contido no cilindro (g)
    {
      id: "FE22_massa_material_liquida",
      output: "massa_material_liquida",
      formula_tex: "m_{material} = m_{cheio} - m_{vazio}",
      formula_expr: "massa_cilindro_cheio - massa_cilindro_vazio",
      vars: [
        { campo: "massa_cilindro_cheio", descricao: "Massa cilindro cheio (g)" },
        { campo: "massa_cilindro_vazio", descricao: "Massa cilindro vazio (g)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui DNER-ME 164/94 (norma anterior). Massa líquida do " +
        "cilindro (método legado). Sem uso no método CP extraído.",
    },
    // #7 — Desvio de espessura (%) — SPECS §Qualidade-Formulas-R3 §3
    {
      id: "FE22_espessura_desvio_pct",
      output: "espessura_desvio_pct",
      formula_tex:
        "\\Delta e = \\frac{e_{cp} - e_{proj}}{e_{proj}} \\times 100",
      formula_expr: "(espessura_cp_cm - altura_camada) / altura_camada * 100",
      vars: [
        { campo: "espessura_cp_cm", descricao: "Espessura média do testemunho (cm)" },
        { campo: "altura_camada", descricao: "Espessura de projeto (cm)" },
      ],
      norma: "DNIT 031/2024-ES §7.3.2; política do cliente, asfalto 15",
      nota:
        "Desvio da espessura medida (média de 4 leituras do testemunho) em relação " +
        "à espessura de projeto. Sem espessura_cp_cm ou altura_camada sai null. " +
        "Novo na T-187.",
    },
    // #8 — Status de espessura: |desvio| ≤ lim_tol_espessura_pct
    {
      id: "FE22_espessura_status",
      output: "espessura_status",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & |\\Delta e| \\leq tol \\\\ 0 & \\text{caso contrário} \\end{cases}",
      formula_expr: "abs(espessura_desvio_pct) <= lim_tol_espessura_pct ? 1 : 0",
      vars: [
        { campo: "espessura_desvio_pct", descricao: "Desvio de espessura (#7)" },
        {
          campo: "lim_tol_espessura_pct",
          descricao: "Tolerância de espessura configurada (± %)",
        },
      ],
      norma: "DNIT 031/2024-ES §7.3.2; política do cliente, asfalto 15",
      nota:
        "Tolerância bilateral de espessura (± 5 % por padrão, tipo " +
        "tolerancia_espessura via dispatcher). Sem desvio ou sem limite sai null. " +
        "Novo na T-187.",
    },
    // #9 — Absorção do CP extraído (%)
    {
      id: "FE22_cp_absorcao_pct",
      output: "cp_absorcao_pct",
      formula_tex:
        "A = \\frac{m_{ssd} - m_{ar}}{m_{ssd} - m_{imersa}} \\times 100",
      formula_expr:
        "100 * (cp_massa_ssd - cp_massa_ar) / (cp_massa_ssd - cp_massa_imersa)",
      vars: [
        { campo: "cp_massa_ssd", descricao: "CP massa SSD (g)" },
        { campo: "cp_massa_ar", descricao: "CP massa ao ar (g)" },
        { campo: "cp_massa_imersa", descricao: "CP massa imersa (g)" },
      ],
      norma: "DNIT 428/2022-ME §6.1.4 Eq. 1",
      nota:
        "Absorção de água do testemunho, em % do volume. No método CILINDRO as " +
        "massas do CP ficam vazias e o resultado sai null. Novo na T-187.",
    },
    // #10 — Condição de validade do método: absorção ≤ 2 %
    {
      id: "FE22_cp_absorcao_status",
      output: "cp_absorcao_status",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & A \\leq 2\\% \\\\ 0 & A > 2\\% \\end{cases}",
      formula_expr: "cp_absorcao_pct <= lim_ms_absorcao_max_pct ? 1 : 0",
      vars: [
        { campo: "cp_absorcao_pct", descricao: "Absorção do CP (#9)" },
        { campo: "lim_ms_absorcao_max_pct", descricao: "Absorção máxima configurada (marshall_cp; default 2 %)" },
      ],
      norma: "DNIT 428/2022-ME §6.1.4 e §6.2",
      nota:
        "Acima de 2 % de absorção a Gmb pelo método SSD não vale: refazer pelo " +
        "§6.2 (CP envolto em filme PVC). É condição de validade do método, não " +
        "gate de aceitação. Novo na T-187.",
    },
  ],
});
