/**
 * FE38 — Textura do pavimento: macrotextura (mancha de areia) e microtextura (pêndulo britânico)
 * (T-252, política do cliente, asfalto 20). Ficha nova, sem planilha legada. Log repetitivo: 1 linha por ponto de medição.
 *
 * Macrotextura (ABNT NBR 16504, mancha de areia): HS = 4V / (π D²), com V o volume de areia espalhado
 * (atributo da ficha, default 25 000 mm³ = 25 cm³) e D a média dos 4 diâmetros da mancha, em mm.
 * Microtextura (ABNT NBR 16780, pêndulo britânico): VDR = média das 5 leituras.
 *
 * Limites (`textura_pista`, configuráveis): a DNIT 031/2024-ES exige VDR ≥ 47 e deixa a macrotextura "definida
 * em projeto" (Anexo D, classes por velocidade diretriz). O HS de 0,6 a 1,2 mm e o piso de 0,4 mm são da
 * política do cliente (asfalto 20), gravados no corporativo; o default da norma para o HS é "sem limite".
 *
 * CONFERIR: o volume da areia e a correção de temperatura do VDR (a ficha usa a média simples das 5 leituras)
 * contra as NBR 16504 e NBR 16780; as edições não foram confirmadas no repositório.
 */
import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

const LEITURAS_PENDULO = [1, 2, 3, 4, 5] as const;
const DIAMETROS = [1, 2, 3, 4] as const;
const PI = 3.141592653589793;

export const FE38_TEXTURA: FichaSpec = comFaixas({
  fe_code: "FE38",
  familia: "misturas_asfalticas",
  titulo: "Textura do Pavimento — Mancha de Areia e Pêndulo",
  norma_principal: "DNIT 031/2024-ES",
  descricao_brief:
    "Macrotextura pela mancha de areia (HS) e microtextura pelo pêndulo britânico (VDR) do revestimento " +
    "asfáltico. Limites configuráveis: VDR ≥ 47 da norma; HS de 0,6 a 1,2 mm e piso de 0,4 mm da política do cliente " +
    "(asfalto 20). Log repetitivo: 1 linha por ponto.",
  regras_r: [],
  atributos: [
    { name: "obra", label: "Obra", tipo: "text", required: true },
    { name: "data_ensaio", label: "Data do ensaio", tipo: "date", required: true },
    { name: "contrato", label: "Contrato", tipo: "text", required: false },
    { name: "executor", label: "Executor", tipo: "text", required: true, placeholder: "Nome do laboratorista / operador" },
    { name: "rodovia", label: "Rodovia", tipo: "text", required: false },
    {
      name: "volume_areia_mm3",
      label: "Volume de areia da mancha (mm³)",
      tipo: "number",
      unidade: "mm³",
      required: true,
      default: 25000,
      min: 1000,
      max: 100000,
      decimals: 0,
      tooltip: "Volume de areia espalhado na mancha (NBR 16504). Padrão: 25 cm³ = 25 000 mm³. CONFERIR contra a norma.",
    },
  ],
  resultado_bruto: [
    {
      name: "pontos",
      label: "Pontos de medição (mancha de areia e pêndulo)",
      tipo: "table_log_rows",
      required: true, // validar exige ao menos 1 registro preenchido (rascunho segue livre)
      tooltip:
        "1 linha por ponto. A política do cliente pede a mancha de areia a cada 100 m por faixa e o pêndulo a cada 300 m " +
        "por faixa (asfalto 20). Preencha só a parte medida: o outro bloco fica sem status.",
      logRowsConfig: {
        maxLinhas: 60,
        colunas: [
          { name: "ponto", label: "Estaca / km", tipo: "text" },
          { name: "faixa", label: "Faixa", tipo: "text" },
          ...DIAMETROS.map((n) => ({
            name: `d${n}`,
            label: `Mancha — diâmetro ${n} (mm)`,
            tipo: "number" as const,
            decimals: 0,
            tooltip: "Diâmetro da mancha de areia em uma direção (4 medidas, a 45° entre si).",
          })),
          {
            name: "d_medio",
            label: "Diâmetro médio (mm)",
            tipo: "number" as const,
            decimals: 1,
            formula_expr: "(d1 + d2 + d3 + d4) / 4",
            formula_tex: "D = \\frac{D_1 + D_2 + D_3 + D_4}{4}",
          },
          {
            name: "hs_mm",
            label: "Altura da mancha de areia HS (mm)",
            tipo: "number" as const,
            decimals: 2,
            formula_expr: `4 * volume_areia_mm3 / (${PI} * d_medio * d_medio)`,
            formula_tex: "HS = \\frac{4V}{\\pi D^2}",
            norma: "DNIT 031/2024-ES (Anexo D)",
            tooltip: "HS = 4V / (π D²). Sem o volume da ficha ou com diâmetro 0, fica vazia.",
          },
          {
            name: "hs_status",
            label: "HS — faixa (limite configurado)",
            tipo: "number" as const,
            decimals: 0,
            formula_expr:
              "round(hs_mm * 100) / 100 >= lim_tex_hs_min_mm && round(hs_mm * 100) / 100 <= lim_tex_hs_max_mm ? 1 : 0",
            norma: "política do cliente, asfalto 20 (HS de 0,6 a 1,2 mm); DNIT 031/2024-ES",
            tooltip: "1 = HS dentro da faixa configurada (política do cliente: 0,6 a 1,2 mm); 0 = fora.",
          },
          {
            name: "hs_abs_status",
            label: "HS — piso absoluto",
            tipo: "number" as const,
            decimals: 0,
            formula_expr: "round(hs_mm * 100) / 100 >= lim_tex_hs_abs_min_mm ? 1 : 0",
            norma: "política do cliente, asfalto 20 (nunca abaixo de 0,4 mm); DNIT 031/2024-ES",
            tooltip: "1 = HS não abaixo do piso configurado (política do cliente: 0,4 mm); 0 = abaixo.",
          },
          ...LEITURAS_PENDULO.map((n) => ({
            name: `p${n}`,
            label: `Pêndulo — leitura ${n}`,
            tipo: "number" as const,
            decimals: 0,
            tooltip: "Leitura do pêndulo britânico (NBR 16780), na escala do aparelho.",
          })),
          {
            name: "vrd_medio",
            label: "VDR médio",
            tipo: "number" as const,
            decimals: 1,
            formula_expr: "(p1 + p2 + p3 + p4 + p5) / 5",
            formula_tex: "VDR = \\frac{\\sum_{i=1}^{5} L_i}{5}",
            tooltip: "Média das 5 leituras. Sem a correção de temperatura (CONFERIR NBR 16780).",
          },
          {
            name: "vrd_status",
            label: "VDR — mínimo (limite configurado)",
            tipo: "number" as const,
            decimals: 0,
            formula_expr: "vrd_medio >= lim_tex_vrd_min ? 1 : 0",
            norma: "DNIT 031/2024-ES (VDR ≥ 47)",
            tooltip: "1 = VDR médio ≥ mínimo configurado (norma: 47); 0 = abaixo.",
          },
        ],
      },
    },
  ],
  formulas: [],
});
