/**
 * FE24 — Medição da Irregularidade Longitudinal (Equipamento Merlin) — T-40.NN.5, Wave 2.
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §2 (inventário Wave 2)
 *
 * **Log repetitivo (`table_log_rows`) com fórmula que mistura linha +
 * atributo de ficha** — segundo caso de uso de `calcularLinhasLog()`
 * (o primeiro foi só-linha em FE18). Cada linha é 1 leitura do equipamento
 * Merlin (histograma de frequências de desnível); o **Fator de Correção**
 * (`fator_correcao`) é uma constante única por ficha (calibração do
 * equipamento), não repetida linha a linha — um único valor por ficha,
 * usado em toda fórmula de `d_mm`.
 *
 * **5 fórmulas por linha, na ordem de dependência:**
 *   k_fracao_ce = g_leituras_consideradas_ce / f_totais_leituras_ce
 *   l_fracao_cd = j_leituras_consideradas_cd / i_totais_leituras_cd
 *   d_mm        = (h_colunas_consideradas_centro + k_fracao_ce + l_fracao_cd) * 5 * fator_correcao
 *   iri_m_km    = 0.593 + 0.0471 * d_mm
 *   qi_cont_km  = iri_m_km * 13
 *
 * Norma: Método Merlin (TRL Report 229 / Banco Mundial) — indicador
 * interno; fora da política do cliente. Regra R7 (QI —
 * indicador contratual de qualidade de rolamento).
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

// ----------------------------------------------------------------------------
// Catálogo FE24 — const única exportada
// ----------------------------------------------------------------------------

export const FE24_MERLIN_IRI: FichaSpec = comFaixas({
  fe_code: "FE24",
  familia: "misturas_asfalticas",
  titulo: "Medição da Irregularidade Longitudinal — Equipamento Merlin",
  norma_principal:
    "Método Merlin (TRL Report 229 / Banco Mundial) — indicador interno; " +
    "fora da política do cliente",
  descricao_brief:
    "Medição de irregularidade longitudinal (IRI/QI) via equipamento " +
    "Merlin — log repetitivo (1 linha por leitura, N por trecho). " +
    "Indicador contratual de qualidade de rolamento (R7).",
  regras_r: ["R7"],
  atributos: [
    {
      name: "obra",
      label: "Obra",
      tipo: "text",
      required: true,
    },
    {
      name: "rodovia",
      label: "Rodovia",
      tipo: "text",
      required: true,
    },
    {
      name: "pista",
      label: "Pista",
      tipo: "text",
      required: true,
    },
    {
      name: "camada",
      label: "Camada",
      tipo: "text",
      required: true,
    },
    {
      name: "data_medicao",
      label: "Data da medição",
      tipo: "date",
      required: true,
    },
    {
      name: "fator_correcao",
      label: "Fator de correção do equipamento",
      tipo: "number",
      required: true,
      min: 0,
      max: 5,
      decimals: 4,
      tooltip:
        "Constante de calibração do equipamento Merlin (única por ficha — " +
        "não se repete por leitura). Usada em todas as linhas para " +
        "calcular D (mm).",
    },
    {
      name: "tipo_obra",
      label: "Tipo de obra",
      tipo: "select",
      options: [
        { value: "novo", label: "Pavimento novo" },
        { value: "restauracao", label: "Restauração" },
      ],
      tooltip:
        "Define o limite de IRI do recebimento (DNIT 442/2023-PRO, asfalto 19): " +
        "pavimento novo ou restauração. Sem o tipo, o status do IRI fica vazio.",
    },
  ],
  resultado_bruto: [
    {
      name: "leituras",
      label: "Leituras Merlin (1 linha por leitura)",
      tipo: "table_log_rows",
      required: true, // validar exige ao menos 1 registro preenchido (rascunho segue livre)
      tooltip:
        "Adicione uma linha por leitura do histograma de frequências.",
      logRowsConfig: {
        maxLinhas: 100,
        colunas: [
          { name: "nro_leitura", label: "Nº leitura", tipo: "text" },
          { name: "estaca_inicial", label: "Estaca/km inicial", tipo: "text" },
          { name: "estaca_final", label: "Estaca/km final", tipo: "text" },
          { name: "faixa", label: "Faixa", tipo: "text" },
          {
            name: "f_totais_leituras_ce",
            label: "Totais leituras — cauda esquerda (F)",
            tipo: "number",
          },
          {
            name: "g_leituras_consideradas_ce",
            label: "Leituras consideradas — cauda esquerda (G)",
            tipo: "number",
          },
          {
            name: "h_colunas_consideradas_centro",
            label: "Colunas consideradas — centro (H)",
            tipo: "number",
          },
          {
            name: "i_totais_leituras_cd",
            label: "Totais leituras — cauda direita (I)",
            tipo: "number",
          },
          {
            name: "j_leituras_consideradas_cd",
            label: "Leituras consideradas — cauda direita (J)",
            tipo: "number",
          },
          {
            name: "k_fracao_ce",
            label: "Fração — cauda esquerda (K)",
            tipo: "number",
            decimals: 4,
            formula_tex: "\\frac{G}{F}",
            formula_expr:
              "g_leituras_consideradas_ce / f_totais_leituras_ce",
            norma: "Método Merlin (TRL 229) — indicador interno",
          },
          {
            name: "l_fracao_cd",
            label: "Fração — cauda direita (L)",
            tipo: "number",
            decimals: 4,
            formula_tex: "\\frac{J}{I}",
            formula_expr:
              "j_leituras_consideradas_cd / i_totais_leituras_cd",
            norma: "Método Merlin (TRL 229) — indicador interno",
          },
          {
            name: "d_mm",
            label: "D — desnível (mm)",
            tipo: "number",
            decimals: 2,
            formula_tex: "(H + K + L) \\times 5 \\times \\text{fator\\_correcao}",
            formula_expr:
              "(h_colunas_consideradas_centro + k_fracao_ce + l_fracao_cd) * 5 * fator_correcao",
            norma: "Método Merlin (TRL 229) — indicador interno",
            tooltip:
              "Método Merlin (TRL 229): D = (H + K + L) × 5 × fator de " +
              "correção, em mm. Indicador interno; não é critério de " +
              "aceitação.",
            nota:
              "fator_correcao é atributo de ficha (constante de calibração " +
              "do equipamento), não uma coluna repetida por linha. Método " +
              "Merlin (TRL 229): histograma de 200 leituras por seção, " +
              "classes de 5 mm, descartando 5 % de cada cauda. Aplicar o " +
              "fator ao IRI (e não ao D) não tem norma que decida " +
              "(conferir TRL RR229).",
          },
          {
            name: "iri_m_km",
            label: "IRI (m/km)",
            tipo: "number",
            decimals: 3,
            formula_tex: "0.593 + 0.0471 \\times D",
            formula_expr: "0.593 + 0.0471 * d_mm",
            norma: "Método Merlin (TRL 229) — indicador interno",
            tooltip:
              "Correlação do TRL (Merlin D → IRI): 0,593 + 0,0471·D. Valor " +
              "indicativo; a aceitação do IRI é por perfilômetro inercial " +
              "(DNIT 442/2023-PRO, asfalto 19).",
            nota:
              "Correlação do TRL (Merlin D → IRI): IRI = 0,593 + 0,0471·D. " +
              "Valor indicativo; a aceitação do IRI no recebimento da camada " +
              "é por perfilômetro inercial (DNIT 442/2023-PRO, asfalto 19). " +
              "Conferir TRL RR229 na íntegra. A coluna iri_status compara este " +
              "valor com o limite por tipo de obra (S3a.3, reverte o Ruling " +
              "D6/T-187): DNIT 442/2023-PRO, asfalto 19 (≤ 1,9 m/km novo; ≤ 2,4 " +
              "restauração). Valor Merlin é indicativo; a aceitação formal é " +
              "por perfilômetro inercial.",
          },
          {
            name: "iri_status",
            label: "IRI — status por tipo de obra",
            tipo: "number",
            decimals: 0,
            formula_expr:
              'tipo_obra == "restauracao" ? (iri_m_km <= lim_iri_restauracao_max_m_km ? 1 : 0) : ' +
              '(tipo_obra == "novo" ? (iri_m_km <= lim_iri_novo_max_m_km ? 1 : 0) : 0 / 0)',
            norma: "DNIT 442/2023-PRO; política do cliente, asfalto 19",
            tooltip:
              "1 = IRI dentro do limite do tipo de obra (novo ou restauração, " +
              "configurável por obra); 0 = acima. Sem tipo de obra ou sem limite, vazio.",
            nota:
              "Limites lim_iri_novo_max_m_km (default 1,9) e " +
              "lim_iri_restauracao_max_m_km (default 2,4), DNIT 442/2023-PRO, " +
              "asfalto 19. Os lim_* chegam pelo contexto da linha (calcularLinhasLog, " +
              "S3a.2). Novo em T-227 S3a.3.",
          },
          {
            name: "qi_cont_km",
            label: "QI (contagem/km)",
            tipo: "number",
            decimals: 2,
            formula_tex: "IRI \\times 13",
            formula_expr: "iri_m_km * 13",
            norma: "Método Merlin (TRL 229) — indicador interno",
            tooltip:
              "QI ≈ 13 × IRI (correspondência dos limites da DNIT 031/2024-ES " +
              "§7.3.5). A DNIT 442/2023-PRO desaconselha a conversão: valor " +
              "indicativo, não de aceitação.",
            nota:
              "QI ≈ 13 × IRI, correspondência adotada nos limites da DNIT " +
              "031/2024-ES §7.3.5 (2,0 ↔ 26; 2,4 ↔ 31). A DNIT 442/2023-PRO " +
              "(NOTA 8) desaconselha converter IRI e QI por correlação: " +
              "valor indicativo, não de aceitação.",
          },
        ],
      },
    },
  ],
  // Ficha de log repetitivo — cálculo é por linha via calcularLinhasLog,
  // fora de calcular()/spec.formulas.
  formulas: [],
});
