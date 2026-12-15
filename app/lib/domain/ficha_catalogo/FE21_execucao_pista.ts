/**
 * FE21 — Controle de Execução de Mistura Asfáltica na Pista (T-40.NN.5, Wave 2).
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §2 (inventário Wave 2)
 *
 * **Log repetitivo (`table_log_rows`), 0 fórmulas de ficha.** Cada linha
 * registra 1 caminhão de mistura descarregado na pista: temperaturas de
 * transporte/aplicação, horários de chegada/descarga/final, peso e
 * estacas de início/fim do trecho aplicado. A tabela não tem
 * fórmula de origem; as 4 colunas `*_status` (T-187, SPECS §Qualidade-
 * Formulas-R3 §7) são novas e usam os atributos da ficha
 * (`temp_projeto_c`, `espessura_camada_cm`). Sem a temperatura de projeto
 * (ou sem a leitura) o status sai `null`, nunca `1`.
 *
 * Controle de processo em campo (R6 temperatura de mistura, R7 espessura/
 * execução) — norma de referência: DNIT 031/2024-ES (§4 c), §7.3.1, §7.3.2,
 * Anexo E).
 *
 * Nota (T-182): o texto de norma de cada coluna fica em `tooltip` da coluna
 * (renderizado como `title` no cabeçalho pela grade).
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

// ----------------------------------------------------------------------------
// Catálogo FE21 — const única exportada
// ----------------------------------------------------------------------------

export const FE21_EXECUCAO_PISTA: FichaSpec = comFaixas({
  fe_code: "FE21",
  familia: "misturas_asfalticas",
  titulo: "Controle de Execução de Mistura Asfáltica — Pista",
  norma_principal: "DNIT 031/2024-ES",
  descricao_brief:
    "Registro de execução em pista por caminhão descarregado — log " +
    "repetitivo (1 linha por caminhão, N por trecho/turno). Temperaturas " +
    "de transporte/aplicação, horários e estacas do trecho (R6, R7; " +
    "DNIT 031/2024-ES). A referência normativa é a DNIT 031/2024-ES.",
  regras_r: ["R6", "R7"],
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
      placeholder: "Ex.: Camada de rolamento, binder",
    },
    {
      name: "data_execucao",
      label: "Data de execução",
      tipo: "date",
      required: true,
    },
    {
      name: "executante_empreiteiro",
      label: "Executante (empreiteiro)",
      tipo: "text",
      required: false,
    },
    {
      name: "temp_projeto_c",
      label: "Temperatura de projeto da mistura (°C)",
      tipo: "number",
      unidade: "°C",
      required: true,
      min: 100,
      max: 200,
      decimals: 0,
      tooltip:
        "Temperatura de projeto da mistura — DNIT 031/2024-ES §7.3.1 e " +
        "Anexo E: ±5 °C.",
    },
    {
      name: "espessura_camada_cm",
      label: "Espessura da camada (cm)",
      tipo: "number",
      unidade: "cm",
      required: false,
      min: 0,
      max: 30,
      decimals: 1,
      tooltip:
        "Opcional. Define o piso de temperatura da superfície da pista: " +
        "> 15 °C se < 3 cm, senão > 10 °C (DNIT 031/2024-ES §4 c).",
    },
  ],
  resultado_bruto: [
    {
      name: "registros",
      label: "Registros de execução (1 linha por caminhão)",
      tipo: "table_log_rows",
      required: true, // validar exige ao menos 1 registro preenchido (rascunho segue livre)
      tooltip:
        "Adicione uma linha por caminhão de mistura descarregado na pista.",
      logRowsConfig: {
        maxLinhas: 60,
        colunas: [
          { name: "ordem_chegada", label: "Ordem de chegada", tipo: "text" },
          { name: "caminhao_placa", label: "Caminhão — placa", tipo: "text" },
          {
            name: "temp_caminhao",
            label: "Temperatura — caminhão (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "DNIT 031/2024-ES Anexo E: cada caminhão, ±5 °C da " +
              "temperatura de projeto.",
          },
          {
            name: "temp_caminhao_status",
            label: "Caminhão — status (tolerância configurada)",
            tipo: "number",
            decimals: 0,
            formula_expr: "abs(temp_caminhao - temp_projeto_c) <= lim_temp_mistura_tol_c ? 1 : 0",
            norma: "DNIT 031/2024-ES Anexo E",
            nota:
              "1 = dentro da tolerância configurada da temperatura de projeto; 0 = fora. Sem a " +
              "temperatura de projeto ou sem a leitura, fica vazio. " +
              "Adicionado em 2026-10 (T-187).",
            tooltip:
              "DNIT 031/2024-ES Anexo E: 1 = caminhão dentro da tolerância configurada da " +
              "temperatura de projeto; 0 = fora.",
          },
          {
            name: "temp_acabadora",
            label: "Temperatura — acabadora (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "DNIT 031/2024-ES §7.3.1 e Anexo E: cada carregamento, ±5 °C " +
              "da temperatura de projeto.",
          },
          {
            name: "temp_acabadora_status",
            label: "Acabadora — status (tolerância configurada)",
            tipo: "number",
            decimals: 0,
            formula_expr: "abs(temp_acabadora - temp_projeto_c) <= lim_temp_mistura_tol_c ? 1 : 0",
            norma: "DNIT 031/2024-ES §7.3.1 e Anexo E",
            nota:
              "1 = dentro da tolerância configurada da temperatura de projeto; 0 = fora. Sem a " +
              "temperatura de projeto ou sem a leitura, fica vazio. " +
              "Adicionado em 2026-10 (T-187).",
            tooltip:
              "DNIT 031/2024-ES §7.3.1 e Anexo E: 1 = acabadora dentro da tolerância configurada " +
              "da temperatura de projeto; 0 = fora.",
          },
          {
            name: "temp_rolagem_inicial",
            label: "Temperatura — rolagem inicial (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "DNIT 031/2024-ES §7.3.1: imediatamente antes de iniciar a " +
              "compactação; ±5 °C do projeto. Piso 145 °C: recomendação na " +
              "DNIT 031/2024-ES §7.3.1; vedação na política do cliente (asfalto 05).",
          },
          {
            name: "temp_rolagem_inicial_status",
            label: "Rolagem inicial — status (tolerância configurada)",
            tipo: "number",
            decimals: 0,
            formula_expr:
              "(abs(temp_rolagem_inicial - temp_projeto_c) <= lim_temp_mistura_tol_c && " +
              "temp_rolagem_inicial >= lim_temp_mistura_min_c) ? 1 : 0",
            norma: "DNIT 031/2024-ES §7.3.1 e Anexo E",
            nota:
              "1 = dentro da tolerância configurada da temperatura de projeto; 0 = fora. Sem a " +
              "temperatura de projeto ou sem a leitura, fica vazio. " +
              "Adicionado em 2026-10 (T-187).",
            tooltip:
              "DNIT 031/2024-ES §7.3.1: 1 = rolagem inicial dentro da tolerância configurada da " +
              "temperatura de projeto; 0 = fora.",
          },
          {
            name: "temp_rolagem_final",
            label: "Temperatura — rolagem final (°C)",
            tipo: "number",
            decimals: 1,
          },
          {
            name: "temp_ambiente",
            label: "Temperatura ambiente (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "Temperatura do ar. O limite da DNIT 031/2024-ES §4 c) é da " +
              "superfície da pista: > 10 °C (> 15 °C para espessura < 3 cm).",
          },
          {
            name: "temp_superficie_pista",
            label: "Temperatura — superfície da pista (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "DNIT 031/2024-ES §4 c): temperatura da superfície da pista " +
              "> 10 °C (> 15 °C para espessura < 3 cm).",
          },
          {
            name: "temp_superficie_status",
            label: "Superfície — status (piso configurado)",
            tipo: "number",
            decimals: 0,
            formula_expr:
              "temp_superficie_pista > " +
              "(sum(espessura_camada_cm) > 0 ? " +
              "(espessura_camada_cm < lim_temp_superficie_espessura_fina_cm ? " +
              "lim_temp_superficie_min_fino_c : lim_temp_superficie_min_c) : " +
              "lim_temp_superficie_min_c) ? 1 : 0",
            norma: "DNIT 031/2024-ES §4 c)",
            nota:
              "1 = superfície acima do piso (15 °C se a espessura informada " +
              "é < 3 cm; 10 °C nos demais casos, inclusive sem espessura); " +
              "0 = abaixo. Sem a leitura, fica vazio. Adicionado em 2026-10 " +
              "(T-187).",
            tooltip:
              "DNIT 031/2024-ES §4 c): 1 = superfície > 10 °C (> 15 °C se a " +
              "espessura < 3 cm); 0 = abaixo do piso.",
          },
          {
            name: "peso_toneladas",
            label: "Peso (toneladas)",
            tipo: "number",
            decimals: 2,
          },
          { name: "ticket_numero", label: "Nº ticket", tipo: "text" },
          { name: "hora_chegada", label: "Horário — chegada", tipo: "time" },
          { name: "hora_descarga", label: "Horário — descarga", tipo: "time" },
          { name: "hora_final", label: "Horário — final", tipo: "time" },
          {
            name: "estaca_inicio",
            label: "Início (estaca/km)",
            tipo: "text",
          },
          { name: "estaca_final", label: "Final (estaca/km)", tipo: "text" },
        ],
      },
    },
  ],
  // Ficha de log repetitivo sem fórmulas — nem por linha, nem agregado.
  // A tabela não tem nenhuma coluna calculada de origem.
  formulas: [],
});
