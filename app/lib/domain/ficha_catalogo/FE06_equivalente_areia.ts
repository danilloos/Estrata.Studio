/**
 * FE06 — Equivalente de areia (T-252, política do cliente, asfalto 02 e asfalto 04).
 *
 * Método: DNER-ME 054/97 (a política cita a DNIT 450/2024-ME). 1 linha por amostra, com 3 provetas.
 *
 * EA de cada proveta = h2 ÷ h1 × 100 (h1 = altura do floculado + areia; h2 = altura da areia lida com o
 * pistão); EA da amostra = média das 3 provetas. Status: EA da amostra ≥ limite (default 55 %, asfalto 02/04).
 *
 * CONFERIR: se a norma pede arredondar a média ao inteiro antes de comparar; aqui compara sem arredondar.
 */
import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

const PROVETAS = [1, 2, 3] as const;

export const FE06_EQUIVALENTE_AREIA: FichaSpec = comFaixas({
  fe_code: "FE06",
  familia: "solos_agregados",
  titulo: "Equivalente de Areia",
  norma_principal: "DNER-ME 054/97; DNIT 450/2024-ME — CONFERIR",
  descricao_brief:
    "Equivalente de areia do agregado miúdo: 3 provetas por amostra, EA = h2 ÷ h1 × 100, média das 3. " +
    "Mínimo configurado (default 55 %, política do cliente, asfalto 02/04). Log repetitivo: 1 linha por amostra.",
  regras_r: [],
  atributos: [
    { name: "obra", label: "Obra", tipo: "text", required: true },
    { name: "data_coleta", label: "Data da coleta", tipo: "date", required: true },
    { name: "contrato", label: "Contrato", tipo: "text", required: false },
    { name: "executor", label: "Executor", tipo: "text", required: true, placeholder: "Nome do laboratorista / operador" },
    { name: "material", label: "Material", tipo: "text", required: false },
    { name: "procedencia", label: "Procedência", tipo: "text", required: false },
  ],
  resultado_bruto: [
    {
      name: "amostras",
      label: "Amostras (3 provetas cada)",
      tipo: "table_log_rows",
      required: true, // validar exige ao menos 1 registro preenchido (rascunho segue livre)
      logRowsConfig: {
        maxLinhas: 12,
        colunas: [
          { name: "amostra", label: "Amostra", tipo: "text" },
          ...PROVETAS.flatMap((n) => [
            {
              name: `h1_${n}`,
              label: `Proveta ${n} — h1 floculado + areia (cm)`,
              tipo: "number" as const,
              decimals: 1,
              tooltip: "h1 = altura do topo do floculado até o fundo da proveta.",
            },
            {
              name: `h2_${n}`,
              label: `Proveta ${n} — h2 areia (cm)`,
              tipo: "number" as const,
              decimals: 1,
              tooltip: "h2 = altura da areia, lida com o pistão.",
            },
          ]),
          ...PROVETAS.map((n) => ({
            name: `ea_${n}`,
            label: `EA proveta ${n} (%)`,
            tipo: "number" as const,
            decimals: 1,
            formula_expr: `h2_${n} * 100 / h1_${n}`,
            formula_tex: "EA = \\frac{h_2}{h_1} \\times 100",
          })),
          {
            name: "ea_media",
            label: "EA média da amostra (%)",
            tipo: "number" as const,
            decimals: 1,
            formula_expr: "(ea_1 + ea_2 + ea_3) / 3",
            formula_tex: "\\overline{EA} = \\frac{EA_1 + EA_2 + EA_3}{3}",
            tooltip: "Média das 3 provetas. Sem as 3 leituras (ou com h1 = 0), fica vazia.",
          },
          {
            name: "ea_status",
            label: "EA — status (mínimo configurado)",
            tipo: "number" as const,
            decimals: 0,
            formula_expr: "ea_media >= lim_ea_min_pct ? 1 : 0",
            norma: "política do cliente, asfalto 02 e asfalto 04 (EA ≥ 55 %); DNIT 450/2024-ME",
            tooltip: "1 = EA média ≥ mínimo configurado (default 55 %); 0 = abaixo.",
          },
        ],
      },
    },
  ],
  formulas: [],
});
