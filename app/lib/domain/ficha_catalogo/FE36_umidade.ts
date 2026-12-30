/**
 * FE36 — Ensaio de umidade (T-252, política do cliente, asfalto 04).
 *
 * Campos: cápsula, massas, umidade e média. Ficha de log repetitivo, como a FE18: 1 linha por determinação.
 *
 * Por linha: água = massa (cápsula + úmido) − massa (cápsula + seco); solo seco = massa (cápsula + seco) −
 * massa da cápsula; umidade = água ÷ solo seco × 100.
 *
 * Status (asfalto 04, agregado na usina, 1 determinação por dia): agregado graúdo ≤ 3 %, agregado miúdo ≤ 4 %. Os
 * limites são configuráveis (`umidade_agregado`): a norma não os fixa, o default é "sem limite" e o corporativo
 * do cliente grava 3 e 4 %. Solo (ou material sem tipo) não tem status.
 *
 * CONFERIR: a DNER-ME 024/94 aparece citada para a umidade; o método de umidade de solos é a DNER-ME 213/94, e a
 * política cita a DNIT 456/2025-ME para agregados (texto da norma fora do repositório).
 */
import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

export const FE36_TIPOS_MATERIAL = ["solo", "agregado_graudo", "agregado_miudo"] as const;
const TIPO_MATERIAL_ROTULO: Record<(typeof FE36_TIPOS_MATERIAL)[number], string> = {
  solo: "Solo",
  agregado_graudo: "Agregado graúdo",
  agregado_miudo: "Agregado miúdo",
};

export const FE36_UMIDADE: FichaSpec = comFaixas({
  fe_code: "FE36",
  familia: "solos_agregados",
  titulo: "Ensaio de Umidade (solo e agregados)",
  norma_principal: "DNER-ME 213/94 (solos); DNIT 456/2025-ME (agregados) — CONFERIR",
  descricao_brief:
    "Umidade por cápsula, em estufa, de solo ou de agregado. Para agregado da usina vale o limite da política " +
    "(graúdo e miúdo). Log repetitivo: 1 linha por determinação.",
  regras_r: [],
  atributos: [
    { name: "obra", label: "Obra", tipo: "text", required: true },
    { name: "data_coleta", label: "Data da coleta", tipo: "date", required: true },
    { name: "contrato", label: "Contrato", tipo: "text", required: false },
    { name: "executor", label: "Executor", tipo: "text", required: true, placeholder: "Nome do laboratorista / operador" },
    {
      name: "tipo_material",
      label: "Material",
      tipo: "select",
      required: true,
      options: FE36_TIPOS_MATERIAL.map((v) => ({ value: v, label: TIPO_MATERIAL_ROTULO[v] })),
      tooltip:
        "Define o limite de umidade: agregado graúdo e miúdo têm limite configurado (política do cliente, asfalto 04); solo não tem status.",
    },
  ],
  resultado_bruto: [
    {
      name: "determinacoes",
      label: "Determinações de umidade (1 linha por cápsula)",
      tipo: "table_log_rows",
      required: true, // validar exige ao menos 1 registro preenchido (rascunho segue livre)
      logRowsConfig: {
        maxLinhas: 40,
        colunas: [
          { name: "ponto", label: "Ponto / sondagem / jazida", tipo: "text" },
          { name: "capsula", label: "Cápsula nº", tipo: "text" },
          { name: "massa_capsula_g", label: "Massa da cápsula (g)", tipo: "number", decimals: 2 },
          { name: "massa_umida_g", label: "Cápsula + material úmido (g)", tipo: "number", decimals: 2 },
          { name: "massa_seca_g", label: "Cápsula + material seco (g)", tipo: "number", decimals: 2 },
          {
            name: "agua_g",
            label: "Massa de água (g)",
            tipo: "number",
            decimals: 2,
            formula_expr: "massa_umida_g - massa_seca_g",
            formula_tex: "M_a = M_{c+u} - M_{c+s}",
          },
          {
            name: "solo_seco_g",
            label: "Massa de material seco (g)",
            tipo: "number",
            decimals: 2,
            formula_expr: "massa_seca_g - massa_capsula_g",
            formula_tex: "M_s = M_{c+s} - M_c",
          },
          {
            name: "umidade_pct",
            label: "Umidade (%)",
            tipo: "number",
            decimals: 2,
            formula_expr: "agua_g / solo_seco_g * 100",
            formula_tex: "w = \\frac{M_a}{M_s} \\times 100",
            tooltip: "Umidade = massa de água ÷ massa de material seco × 100. Sem material seco, fica vazia.",
          },
          {
            name: "umidade_status",
            label: "Umidade — status (limite configurado)",
            tipo: "number",
            decimals: 0,
            // Limite ausente, nulo ou o "sem limite" de 100 % → status nulo (a tela mostra "Limite não configurado").
            formula_expr:
              'tipo_material == "agregado_graudo" ? (lim_umid_agr_graudo_max_pct < 100 ? (umidade_pct <= lim_umid_agr_graudo_max_pct ? 1 : 0) : 0 / 0) : ' +
              '(tipo_material == "agregado_miudo" ? (lim_umid_agr_miudo_max_pct < 100 ? (umidade_pct <= lim_umid_agr_miudo_max_pct ? 1 : 0) : 0 / 0) : 0 / 0)',
            limite_expr:
              // `|| 0`: material sem tipo vira "na" (a comparação com variável ausente daria null).
              '((tipo_material == "agregado_graudo") || 0) ? lim_umid_agr_graudo_max_pct : ' +
              '(((tipo_material == "agregado_miudo") || 0) ? lim_umid_agr_miudo_max_pct : "na")',
            norma: "política do cliente, asfalto 04 (graúdo ≤ 3 %, miúdo ≤ 4 %); DNIT 456/2025-ME",
            tooltip:
              "1 = umidade dentro do limite configurado do agregado (graúdo ou miúdo); 0 = acima. Solo não tem status.",
          },
        ],
      },
    },
  ],
  formulas: [],
});
