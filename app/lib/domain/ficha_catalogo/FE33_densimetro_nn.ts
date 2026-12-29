/**
 * FE33 — Compactação por Densímetro Não-Nuclear (T-40.NN.1).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §3 (R4) e §12.
 *
 * Alternativa ao FE22 (sonda rotativa): usa densímetro não-nuclear (ex.:
 * Troxler eletrônico, Humboldt) para medir densidade e umidade in-situ
 * sem extração de amostra. Mais rápido (segundos por ponto) e não-destrutivo,
 * mas requer calibração rigorosa contra blocos de referência.
 *
 * Faz parte do Wave 1 (7 FEs críticos). Família `misturas_asfalticas`,
 * etapa `aplicacao` (controle de pista).
 *
 * Normas principais:
 *   - DNIT 431/2020-ME — densímetro não nuclear calibrado por traço (§7);
 *     substitui ASTM D7757 (norma anterior)
 *   - DNIT 031/2024-ES §7.3.1 — GC 97 % a 100 % da Gmb de projeto
 *
 * **10 fórmulas** (T-187, SPECS §Qualidade-Formulas-R3 §3):
 *
 *   #1  leitura_densidade_umida = média das 5 leituras do ponto (g/cm³)
 *   #2  densidade_campo_umida   = Gmb do CP extraído ou leitura média
 *   #3  densidade_campo_seca    = ((leitura + offset) / (1 + w/100)) / 0,9971
 *                                 (densímetro) ou Gmb do CP (extraído)
 *   #4  gc_pct                  = ρ_seca / Gmb_projeto × 100
 *   #5  vazios_pct              = (1 − ρ_seca / Gmm) × 100
 *   #6  gc_status               = lim_meta_gc_min <= GC <= 100 ? 1 : 0
 *   #7  calibracao_status       = desvio-padrão da calibração <= 0,04 ? 1 : 0
 *   #8  cp_absorcao_pct         = 100 (SSD − ar) / (SSD − imersa)
 *   #9  cp_absorcao_status      = absorção <= 2 % ? 1 : 0
 *   #10 desvio_calibracao_pct   = verificação diária contra o bloco do fabricante
 *
 * Controle de processo: a aceitação do lote é pelo testemunho (FE22) — política do cliente
 * asfalto 14. Por isso a FE33 não entra nos ensaios obrigatórios do lote.
 *
 * **Nota técnica:** as fórmulas deduzidas não substituem revisão por
 * engenheiro de pavimentos. Hipóteses documentadas em cada `nota`.
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";
import { ATRIBUTOS_GMM } from "./_gmm";

// ----------------------------------------------------------------------------
// Catálogo FE33 — const única exportada
// ----------------------------------------------------------------------------

export const FE33_DENSIMETRO_NN: FichaSpec = comFaixas({
  fe_code: "FE33",
  familia: "misturas_asfalticas",
  titulo: "Compactação por Densímetro Não-Nuclear",
  norma_principal: "DNIT 431/2020-ME (calibrado por traço, §7) + DNIT 031/2024-ES §7.3.1",
  descricao_brief:
    "Densidade in situ por densímetro não nuclear calibrado por traço (DNIT " +
    "431/2020-ME); GC contra a Gmb de projeto (DNIT 031/2024-ES §7.3.1). " +
    "Controle de processo, calibrado por traço; a aceitação do lote é pelo " +
    "testemunho (FE22) — política do cliente, asfalto 14. 10 fórmulas: leitura média de 5, " +
    "densidades, GC e status, vazios, status da calibração, absorção do CP e " +
    "desvio da verificação diária.",
  regras_r: ["R4"],
  outputs_principais: [
    "gc_pct",
    "gc_status",
    "vazios_pct",
    "calibracao_status",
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
    },
    {
      name: "equipamento_id",
      label: "Identificação do equipamento",
      tipo: "text",
      required: true,
      placeholder: "Ex.: Troxler 3450 S/N 12345",
      tooltip:
        "Modelo e série do densímetro. Necessário para rastreabilidade de " +
        "calibração.",
    },
    {
      name: "calibracao_data",
      label: "Data da última calibração",
      tipo: "date",
      required: true,
      tooltip:
        "Data da calibração para o traço em uso (DNIT 431/2020-ME §7.1, uma por " +
        "mistura, na pista e na faixa de temperatura do ensaio). Ensaios " +
        "comparativos com CPs extraídos a cada 1.000 m³ ou 10 dias de serviço " +
        "(§10.4). A validade de 12 meses é recomendação ASTM D7757/fabricante, fora " +
        "da DNIT 431.",
    },
    {
      name: "metodo_gc",
      label: "Método de densidade",
      tipo: "select",
      required: true,
      default: "DENSIMETRO",
      options: [
        {
          value: "DENSIMETRO",
          label: "Densímetro não nuclear",
          tooltip:
            "Leitura do densímetro ajustada pelo offset do traço (DNIT 431/2020-ME §7.5; equivalente ASTM D7757).",
        },
        {
          value: "CP_EXTRAIDO",
          label: "CP extraído (D2726)",
          tooltip:
            "Testemunho: Gmb = A/(C−B), DNIT 428/2022-ME Eq. 6 (equivalente ASTM D2726).",
        },
      ],
      tooltip:
        "Define o conjunto de fórmulas de densidade. Fichas legadas " +
        "permanecem no método densímetro (default).",
    },
    ...ATRIBUTOS_GMM,
  ],
  resultado_bruto: [
    {
      name: "leituras_tabela",
      label: "Leituras do densímetro — 5 por ponto (g/cm³)",
      tipo: "table_replicates",
      required: true,
      tooltip: "DNIT 431/2020-ME §8.4.4 e Fig. A2: cinco leituras por local, vale a média",
      tooltip_long:
        "Display do densímetro em g/cm³ (resolução 0,001). Cinco leituras por local de " +
        "ensaio; a ficha usa a média (DNIT 431/2020-ME §8.4.4 e Fig. A2). " +
        "SPECS §Qualidade-Formulas-R3 §3.",
      tableConfig: {
        cols: ["ponto"],
        rows: ["l1", "l2", "l3", "l4", "l5"],
        aliasPrefix: "ld",
      },
    },
    {
      name: "offset_calibracao_gcm3",
      label: "Offset da calibração por traço (g/cm³)",
      tipo: "number",
      required: true,
      default: 0,
      min: -0.5,
      max: 0.5,
      decimals: 3,
      tooltip:
        "Diferença média entre a MEa dos CPs extraídos e o densímetro (DNIT 431/2020-ME §7.5.1–7.5.2).",
      tooltip_long:
        "Offset do traço: média das diferenças entre a massa específica aparente dos CPs " +
        "extraídos e a leitura do densímetro em 5 locais (DNIT 431/2020-ME §7.5.1–7.5.2). " +
        "É somado à leitura média antes de converter em Gmb. SPECS §Qualidade-Formulas-R3 §3.",
    },
    {
      name: "desvio_padrao_calibracao_gcm3",
      label: "Desvio-padrão da calibração (g/cm³)",
      tipo: "number",
      required: false,
      min: 0,
      max: 0.2,
      decimals: 3,
      tooltip:
        "Desvio-padrão das diferenças da calibração; aceito até 0,04 g/cm³ (DNIT 431/2020-ME §7.5.2–7.5.3).",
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
        "Densidade aparente do corpo de prova moldado na dosagem (Marshall). GC = Gmb de " +
        "campo ÷ Gmb de projeto × 100 (DNIT 031/2024-ES §7.3.1 Eq. 1; DNIT 431/2020-ME " +
        "§3.3). Sem este valor o GC e o status não são calculados. " +
        "SPECS §Qualidade-Formulas-R3 §3.",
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
        "Método CP_EXTRAIDO: massa seca ao ar do corpo de prova extraído.",
    },
    {
      name: "cp_massa_imersa",
      label: "CP extraído — massa imersa (g)",
      tipo: "number",
      required: false,
      min: 0,
      max: 20000,
      decimals: 1,
      tooltip: "Método CP_EXTRAIDO: massa do CP imerso em água.",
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
        "Método CP_EXTRAIDO: massa saturada superfície seca do CP.",
    },
    {
      name: "leitura_umidade_pct",
      label: "Leitura de umidade (%)",
      tipo: "number",
      required: true,
      default: 0,
      min: 0,
      max: 30,
      decimals: 2,
      tooltip:
        "Display do densímetro — umidade in-situ. " +
        "CBUQ usinado quente residual tipicamente 0-2%.",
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
      name: "temperatura_material",
      label: "Temperatura do material (°C)",
      tipo: "number",
      required: false,
      min: 0,
      max: 200,
      decimals: 1,
      tooltip:
        "Temperatura da camada no momento da leitura. Densímetros " +
        "eletrônicos podem exigir correção por temperatura.",
    },
    {
      name: "profundidade_medida",
      label: "Profundidade de medição (mm)",
      tipo: "number",
      required: false,
      default: 75,
      min: 0,
      max: 300,
      decimals: 0,
      tooltip:
        "Profundidade da leitura (modo direto vs retroespaljado). " +
        "Troxler padrão 75mm.",
    },
    {
      name: "massa_calibracao",
      label: "Massa do bloco de calibração (g/cm³ ref.)",
      tipo: "number",
      required: true,
      min: 1.5,
      max: 3.0,
      decimals: 3,
      tooltip:
        "Bloco padrão do fabricante (DNIT 431/2020-ME Nota 3) — verificação " +
        "operacional, não substitui a calibração por traço.",
    },
    {
      name: "leitura_calibracao_diaria",
      label: "Leitura da verificação diária (g/cm³)",
      tipo: "number",
      required: true,
      min: 1.5,
      max: 3.0,
      decimals: 3,
      tooltip:
        "Bloco padrão do fabricante (DNIT 431/2020-ME Nota 3) — verificação " +
        "operacional, não substitui a calibração por traço.",
    },
  ],
  formulas: [
    // #1 — Leitura média do densímetro (g/cm³) — SPECS §Qualidade-Formulas-R3 §3
    // avg ignora leituras vazias; sem nenhuma leitura sai null.
    {
      id: "FE33_leitura_densidade_umida",
      output: "leitura_densidade_umida",
      formula_tex:
        "L = \\frac{1}{5}\\sum_{i=1}^{5} L_i",
      formula_expr:
        "avg(ld_ponto_l1, ld_ponto_l2, ld_ponto_l3, ld_ponto_l4, ld_ponto_l5)",
      vars: [
        { campo: "ld_ponto_l1", descricao: "Leitura 1 do ponto (g/cm³)" },
        { campo: "ld_ponto_l2", descricao: "Leitura 2 do ponto (g/cm³)" },
        { campo: "ld_ponto_l3", descricao: "Leitura 3 do ponto (g/cm³)" },
        { campo: "ld_ponto_l4", descricao: "Leitura 4 do ponto (g/cm³)" },
        { campo: "ld_ponto_l5", descricao: "Leitura 5 do ponto (g/cm³)" },
      ],
      norma: "DNIT 431/2020-ME §8.4.4 e Fig. A2",
      nota:
        "Média das cinco leituras do local de ensaio (resolução 0,001 g/cm³). " +
        "Leituras em branco são ignoradas. Novo na T-187 — antes: leitura única " +
        "digitada (leitura_densidade_umida era input).",
    },
    // #2 — Densidade de campo úmida (display médio ou Gmb do CP)
    // Declarada ANTES da #3: o ramo CP extraído da #3 lê esta saída e
    // calcular() avalia na ordem do array (até 2026-10 o ramo saía null).
    {
      id: "FE33_dens_campo_umida",
      output: "densidade_campo_umida",
      formula_tex:
        "\\rho_{umida} = \\begin{cases} \\frac{m_{ar}}{m_{ssd} - m_{imersa}} & \\text{CP extraído} \\\\ \\bar{L}_{display} & \\text{Densímetro} \\end{cases}",
      formula_expr:
        'metodo_gc == "CP_EXTRAIDO" ? cp_massa_ar / (cp_massa_ssd - cp_massa_imersa) : leitura_densidade_umida',
      vars: [
        { campo: "metodo_gc", descricao: "Método (DENSIMETRO/CP_EXTRAIDO)" },
        { campo: "cp_massa_ar", descricao: "CP massa ao ar (g)" },
        { campo: "cp_massa_imersa", descricao: "CP massa imersa (g)" },
        { campo: "cp_massa_ssd", descricao: "CP massa SSD (g)" },
        { campo: "leitura_densidade_umida", descricao: "Leitura média do display (#1)" },
      ],
      norma: "DNIT 428/2022-ME Eq. 6 / DNIT 431/2020-ME §9.3",
      nota:
        "Substitui ASTM D7757 / D2726 (norma anterior). CP extraído: Gmb " +
        "= A/(C−B) (equivalente ASTM D2726). Densímetro: média das 5 leituras do " +
        "display (DNIT 431/2020-ME §8.4.4; equivalente ASTM D7757).",
    },
    // #3 — Densidade de campo seca / Gmb de campo (híbrido)
    //
    // CP_EXTRAIDO: Gmb direto (sem correção de umidade no CP)
    // DENSIMETRO: ((leitura + offset) / (1 + w/100)) / 0,9971
    {
      id: "FE33_dens_campo_seca",
      output: "densidade_campo_seca",
      formula_tex:
        "\\rho_{seca} = \\begin{cases} \\rho_{CP} & \\text{CP extraído} \\\\ \\frac{(\\bar{L} + \\delta)/(1 + w/100)}{0{,}9971} & \\text{Densímetro} \\end{cases}",
      formula_expr:
        'metodo_gc == "CP_EXTRAIDO" ? densidade_campo_umida : ((leitura_densidade_umida + offset_calibracao_gcm3) / (1 + leitura_umidade_pct / 100)) / 0.9971',
      vars: [
        { campo: "metodo_gc", descricao: "Método (DENSIMETRO/CP_EXTRAIDO)" },
        { campo: "densidade_campo_umida", descricao: "Densidade (#2)" },
        { campo: "leitura_densidade_umida", descricao: "Leitura média do display (#1)" },
        { campo: "offset_calibracao_gcm3", descricao: "Offset da calibração por traço (g/cm³)" },
        { campo: "leitura_umidade_pct", descricao: "Leitura umidade (%)" },
      ],
      norma:
        "DNIT 431/2020-ME §7.5 (offset) / DNIT 427/2020-ME Eq. 2 (÷ 0,9971) / DNIT 428/2022-ME Eq. 6 (CP)",
      nota:
        "Substitui ASTM D7757 / D2726 (norma anterior). A leitura ajustada " +
        "pelo offset do traço (DNIT 431/2020-ME §7.5.1–7.5.2) é massa específica em " +
        "g/cm³; dividida por 0,9971 (massa específica da água, DNIT 427/2020-ME " +
        "Eq. 2) vira Gmb adimensional, comparável à gmb_projeto. A divisão por " +
        "(1 + w/100) permanece pelo Ruling D4 da R2 (pergunta ao laboratório: o " +
        "display mostra a densidade úmida ou já corrigida?). Corrigido em 2026-10 " +
        "(T-187) — antes: leitura / (1 + w/100), sem offset e sem ÷ 0,9971.",
    },
    // #4 — Grau de Compactação (%) — R4 compulsório
    //
    // GC = (Gmb campo / Gmb de projeto) * 100 (DNIT 031/2024-ES §7.3.1 Eq. 1)
    // SPECS §Qualidade-Formulas-R3 §3
    {
      id: "FE33_gc_pct",
      output: "gc_pct",
      formula_tex:
        "GC = \\frac{G_{mb,campo}}{G_{mb,projeto}} \\times 100",
      formula_expr: "densidade_campo_seca / gmb_projeto * 100",
      vars: [
        { campo: "densidade_campo_seca", descricao: "Gmb de campo (#3)" },
        { campo: "gmb_projeto", descricao: "Gmb de projeto (dosagem)" },
      ],
      norma: "DNIT 031/2024-ES §7.3.1 Eq. 1; DNIT 431/2020-ME §3.3",
      nota:
        "Substitui DNIT 031/2006-ES (R4), referência anterior. GC = Gmb de " +
        "campo ÷ Gmb de projeto × 100 (política do cliente, asfalto 14). Sem gmb_projeto o GC sai " +
        "null. Corrigido em 2026-10 (T-187) — antes: densidade_campo_seca / " +
        "densidade_maxima_teorica_gmm × 100 (sobre o Gmm, que mede vazios; a nota " +
        "antiga 'faixa aceitável 92–100 %, abaixo de 92 % recompactação' " +
        "contradizia o gate de 97 % e não consta da 031/2024).",
    },
    // #5 — Vazios de campo (%)
    //
    // Vv = (1 - Gmb/Gmm) * 100 (DNIT 428/2022-ME §7.4 Eq. 12)
    {
      id: "FE33_vazios_pct",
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
        "Vazios de campo contra o Gmm (FE34, DNIT 427/2020-ME). A DNIT " +
        "031/2024-ES fixa Vv de projeto em 3 % a 5 % (Tab. 4); não há limite de " +
        "Vv de campo. Corrigido em 2026-10 (T-182) — antes: 100 - gc_gmm_pct.",
    },
    // #6 — Status: lim_meta_gc_min ≤ GC ≤ 100% (DNIT 031/2024-ES §7.3.1, resultado individual)
    //
    // lim_meta_gc_min (97 por padrão) vem do tipo `meta_gc` via dispatcher
    // (ficha_gates.ts); o teto 100 é da norma. Sem o limite ou sem GC → null.
    {
      id: "FE33_gc_status",
      output: "gc_status",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & GC_{min} \\leq GC \\leq 100\\% \\\\ 0 & \\text{caso contrário} \\end{cases}",
      // T-214 B-04 (DECISÃO-31): compara o GC com 1 casa decimal — o número
      // que o laudo exibe (igual à FE22). `round` do _safe_eval só arredonda
      // para inteiro.
      formula_expr:
        "round(gc_pct * 10) / 10 >= lim_meta_gc_min && round(gc_pct * 10) / 10 <= lim_vol_gc_max ? 1 : 0",
      vars: [
        { campo: "gc_pct", descricao: "Grau de Compactação (#4), arredondado a 1 casa" },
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
        "Tab. A1, n ≥ 5; §7.5); este status é o resultado individual do ponto. " +
        "Controle de processo, calibrado por traço; a aceitação do lote é pelo " +
        "testemunho (FE22) — política do cliente, asfalto 14. O mínimo vem de lim_meta_gc_min (97 por " +
        "padrão) e o teto vem de lim_vol_gc_max (100 por padrão, DNIT 031 §7.3.1). Corrigido em 2026-10 (T-187) — " +
        "antes: gc_gmm_pct >= 97 && gc_gmm_pct <= 100 (faixa aplicada ao GC sobre o " +
        "Gmm, o que equivalia a exigir Vv de campo ≤ 3 %).",
    },
    // #7 — Status da calibração por traço: desvio-padrão ≤ 0,04 g/cm³
    {
      id: "FE33_calibracao_status",
      output: "calibracao_status",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & s_{cal} \\leq 0{,}04 \\\\ 0 & s_{cal} > 0{,}04 \\end{cases}",
      formula_expr: "desvio_padrao_calibracao_gcm3 <= lim_calib_densimetro_max_gcm3 ? 1 : 0",
      vars: [
        { campo: "lim_calib_densimetro_max_gcm3", descricao: "Desvio-padrão máximo configurado (tolerancia_densidade; default 0,04)" },
        {
          campo: "desvio_padrao_calibracao_gcm3",
          descricao: "Desvio-padrão da calibração (g/cm³)",
        },
      ],
      norma: "DNIT 431/2020-ME §7.5.2–7.5.3",
      nota:
        "A calibração do traço só vale com desvio-padrão das diferenças (CP extraído − " +
        "densímetro) de até 0,04 g/cm³. Limite em lim_calib_densimetro_max_gcm3 (0,04 por padrão). Sem o desvio-padrão ou sem o limite sai null. Novo " +
        "na T-187.",
    },
    // #8 — Absorção do CP extraído (%)
    {
      id: "FE33_cp_absorcao_pct",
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
        "Absorção de água do CP extraído, em % do volume. No método densímetro as " +
        "massas do CP ficam vazias e o resultado sai null. Novo na T-187.",
    },
    // #9 — Condição de validade do método: absorção ≤ 2 %
    {
      id: "FE33_cp_absorcao_status",
      output: "cp_absorcao_status",
      formula_tex:
        "\\text{status} = \\begin{cases} 1 & A \\leq 2\\% \\\\ 0 & A > 2\\% \\end{cases}",
      formula_expr: "cp_absorcao_pct <= lim_ms_absorcao_max_pct ? 1 : 0",
      vars: [
        { campo: "cp_absorcao_pct", descricao: "Absorção do CP (#8)" },
        { campo: "lim_ms_absorcao_max_pct", descricao: "Absorção máxima configurada (marshall_cp; default 2 %)" },
      ],
      norma: "DNIT 428/2022-ME §6.1.4 e §6.2",
      nota:
        "Acima de 2 % de absorção a Gmb pelo método SSD não vale: refazer pelo " +
        "§6.2 (CP envolto em filme PVC). É condição de validade do método, não " +
        "gate de aceitação. Novo na T-187.",
    },
    // #10 — Desvio da verificação diária de calibração (%)
    //
    // desvio = (leitura_cal - massa_ref) / massa_ref * 100
    // Deve estar em ±2% para o equipamento ser considerado válido.
    {
      id: "FE33_desvio_calibracao_pct",
      output: "desvio_calibracao_pct",
      formula_tex:
        "\\Delta_{cal} = \\frac{L_{cal} - m_{ref}}{m_{ref}} \\times 100",
      formula_expr:
        "(leitura_calibracao_diaria - massa_calibracao) / massa_calibracao * 100",
      vars: [
        { campo: "leitura_calibracao_diaria", descricao: "Leitura verificação diária (g/cm³)" },
        { campo: "massa_calibracao", descricao: "Massa referência bloco (g/cm³)" },
      ],
      norma: "indicador interno (não normativo)",
      nota:
        "Substitui ASTM D7757 §8 (calibração), norma anterior. " +
        "Verificação diária contra o bloco do fabricante (DNIT 431/2020-ME Nota 3; " +
        "tolerância de ± 2 % conforme o fabricante/ASTM D7757, não da DNIT 431). A " +
        "calibração normativa é o offset por traço (§7.5) e o seu desvio-padrão " +
        "(calibracao_status).",
    },
  ],
});
