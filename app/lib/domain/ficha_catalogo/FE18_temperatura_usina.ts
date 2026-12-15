/**
 * FE18 — Controle de Temperatura de Insumos e da Mistura (Usina) — T-40.NN.5.
 *
 * Spec: SPECS-Pavicycle.studio.md §M5-Fichas §2 (inventário Wave 2)
 * Até 28 registros/turno.
 *
 * **Prova de arquitetura `table_log_rows` (T-40.NN.5).** Primeira FE a usar
 * o novo tipo de campo desenhado para fichas de **log repetitivo**: cada
 * caminhão que chega à usina gera 1 registro (linha) com hora, placa e
 * temperaturas medidas — o usuário adiciona quantas linhas forem
 * necessárias no turno (até ~28 na prática de campo), não 1 cálculo fixo
 * por submissão como FE14/FE15/FE17.
 *
 * **3 colunas calculadas por linha (não por ficha):**
 *   temp_mistura_media  = AVERAGE(1ª, 2ª, 3ª leitura)   indicador interno
 *   temp_mistura_status = |média − projeto| ≤ 5 °C       (SPECS §Qualidade-
 *                         Formulas-R3 §7; DNIT 031/2024-ES §7.2.1, Anexo E)
 *   umidade_status      = umidade abaixo do limite configurado (§7.2.4 b);
 *                         com `tipo_agregado` = basáltico vale o limite próprio
 *                         do basáltico (política do cliente, asfalto 09: "máximo", então <=)
 *
 * Contexto de cada linha para `calcularLinhasLog()`: os campos DAQUELA
 * linha mais os atributos da ficha (`temp_mistura_projeto_c`), como na FE24
 * (`fator_correcao`). Sem a temperatura de projeto o status sai `null`,
 * nunca `1`.
 *
 * Norma de referência: DNIT 031/2024-ES (§5.4.4, §5.4.5, §7.2.1, Anexo E);
 * ABNT NBR 15184:2021 para a curva viscosidade–temperatura — regra
 * contratual R6 (temperatura de mistura).
 *
 * Nota (T-182): o texto de norma de cada coluna fica em `tooltip` da coluna
 * (renderizado como `title` no cabeçalho pela grade).
 */

import type { FichaSpec } from "./_types";
import { comFaixas } from "./_faixas_campos";

/** Tipos de agregado da ficha (S5.1, DECISÃO-72). Fonte única; o atributo `tipo_agregado` deriva daqui. */
export const FE18_TIPOS_AGREGADO = ["basaltico", "outro"] as const;
const TIPO_AGREGADO_ROTULO: Record<(typeof FE18_TIPOS_AGREGADO)[number], string> = {
  basaltico: "Basáltico",
  outro: "Outro",
};

// ----------------------------------------------------------------------------
// Catálogo FE18 — const única exportada
// ----------------------------------------------------------------------------

export const FE18_TEMPERATURA_USINA: FichaSpec = comFaixas({
  fe_code: "FE18",
  familia: "misturas_asfalticas",
  titulo: "Controle de Temperatura de Insumos e da Mistura — Usina",
  norma_principal:
    "DNIT 031/2024-ES; ABNT NBR 15184:2021 (curva viscosidade–temperatura)",
  descricao_brief:
    "Registro de temperatura de ligante, agregado e mistura por caminhão " +
    "recebido na usina — log repetitivo (1 linha por registro, N por " +
    "turno). Controla a faixa de temperatura de usinagem (R6).",
  regras_r: ["R6"],
  atributos: [
    {
      name: "obra",
      label: "Obra",
      tipo: "text",
      required: true,
    },
    {
      name: "data_coleta",
      label: "Data da coleta",
      tipo: "date",
      required: true,
    },
    {
      name: "contrato",
      label: "Contrato",
      tipo: "text",
      required: false,
    },
    {
      name: "executor",
      label: "Executor",
      tipo: "text",
      required: true,
      placeholder: "Nome do laboratorista / operador",
    },
    {
      name: "tipo_agregado",
      label: "Tipo de agregado",
      tipo: "select",
      required: false,
      options: FE18_TIPOS_AGREGADO.map((v) => ({ value: v, label: TIPO_AGREGADO_ROTULO[v] })),
      tooltip:
        "Define o limite de umidade da mistura: com agregado basáltico vale o limite " +
        "basáltico configurado; sem tipo informado ou com outro agregado, o limite comum.",
    },
    {
      name: "temp_mistura_projeto_c",
      label: "Temperatura de projeto da mistura (°C)",
      tipo: "number",
      unidade: "°C",
      required: true,
      min: 100,
      max: 200,
      decimals: 0,
      tooltip:
        "Temperatura de projeto da mistura — DNIT 031/2024-ES §7.2.1 e " +
        "Anexo E: ±5 °C por caminhão.",
    },
  ],
  resultado_bruto: [
    {
      name: "registros",
      label: "Registros de temperatura (1 linha por caminhão)",
      tipo: "table_log_rows",
      required: true, // validar exige ao menos 1 registro preenchido (rascunho segue livre)
      tooltip:
        "Adicione uma linha por caminhão/registro. Até ~28 registros/turno " +
        "na prática de campo — sem limite rígido na ficha digital.",
      logRowsConfig: {
        maxLinhas: 60,
        colunas: [
          { name: "registro", label: "Registro nº", tipo: "text" },
          { name: "hora", label: "Hora", tipo: "time" },
          {
            name: "temp_ligante_tanque",
            label: "Temp. ligante — tanque (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "Indicador de processo (DNIT 031/2024-ES §5.3.1); o controle " +
              "normativo é o da bomba dosadora.",
          },
          {
            name: "temp_ligante_bomba",
            label: "Temp. ligante — bomba dosadora (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "DNIT 031/2024-ES §7.2.1 b) e Anexo E: ±5 °C da temperatura de " +
              "projeto, no mínimo a cada 4 h; CAP entre 107 °C e 177 °C " +
              "(§5.4.4).",
          },
          {
            name: "temp_agregado_saida_secador",
            label: "Temp. agregado — saída secador (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "DNIT 031/2024-ES §7.2.1 a) e Anexo E: ±5 °C do projeto, no " +
              "mínimo a cada 4 h; agregado 10 a 15 °C acima da temperatura " +
              "do CAP (§5.4.5).",
          },
          { name: "placa_caminhao", label: "Placa do caminhão", tipo: "text" },
          {
            name: "temp_mistura_1",
            label: "Temp. mistura — 1ª leitura (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "DNIT 031/2024-ES §7.2.1 c) e Anexo E: cada caminhão na saída " +
              "da usina, ±5 °C da temperatura de projeto.",
          },
          {
            name: "temp_mistura_2",
            label: "Temp. mistura — 2ª leitura (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "DNIT 031/2024-ES §7.2.1 c) e Anexo E: cada caminhão na saída " +
              "da usina, ±5 °C da temperatura de projeto.",
          },
          {
            name: "temp_mistura_3",
            label: "Temp. mistura — 3ª leitura (°C)",
            tipo: "number",
            decimals: 1,
            tooltip:
              "DNIT 031/2024-ES §7.2.1 c) e Anexo E: cada caminhão na saída " +
              "da usina, ±5 °C da temperatura de projeto.",
          },
          {
            name: "temp_mistura_media",
            label: "Temp. mistura — média (°C)",
            tipo: "number",
            decimals: 1,
            formula_tex: "\\frac{t_1+t_2+t_3}{3}",
            formula_expr:
              "(temp_mistura_1 + temp_mistura_2 + temp_mistura_3) / 3",
            norma: "Indicador interno (média das 3 leituras do caminhão)",
            tooltip:
              "Média das 3 leituras do caminhão é indicador interno. A DNIT " +
              "031/2024-ES (§7.2.1 c, Anexo E) avalia a temperatura do " +
              "caminhão individualmente, em ±5 °C da temperatura de projeto; " +
              "conferir cada leitura, não só a média.",
          },
          {
            name: "temp_mistura_status",
            label: "Temp. mistura — status (tolerância configurada)",
            tipo: "number",
            decimals: 0,
            formula_expr:
              "(abs(temp_mistura_1 - temp_mistura_projeto_c) <= lim_temp_mistura_tol_c && " +
              "abs(temp_mistura_2 - temp_mistura_projeto_c) <= lim_temp_mistura_tol_c && " +
              "abs(temp_mistura_3 - temp_mistura_projeto_c) <= lim_temp_mistura_tol_c) ? 1 : 0",
            norma: "DNIT 031/2024-ES §7.2.1 c) e Anexo E",
            nota:
              "1 = as 3 leituras do caminhão dentro da tolerância configurada da temperatura " +
              "de projeto; 0 = alguma fora. Sem a temperatura de projeto " +
              "(atributo da ficha) ou sem as 3 leituras, fica vazio. " +
              "Adicionado em 2026-10 (T-187); passou de média para cada " +
              "leitura em 2026-11 (auditoria fichas fase 0, A1).",
            tooltip:
              "DNIT 031/2024-ES §7.2.1 c) e Anexo E: 1 = as 3 leituras do " +
              "caminhão dentro da tolerância configurada da temperatura de projeto; 0 = alguma fora.",
          },
          {
            name: "umidade_mistura_pct",
            label: "Umidade da mistura (%)",
            tipo: "number",
            decimals: 2,
            tooltip:
              "DNIT 031/2024-ES §7.2.4 b) e Anexo E: 1 determinação por dia, " +
              "estufa a 105 °C até constância de massa; vale o limite configurado " +
              "(com agregado basáltico, o limite próprio do basáltico).",
          },
          {
            name: "umidade_status",
            label: "Umidade — status (umidade máxima configurada)",
            tipo: "number",
            decimals: 0,
            formula_expr:
              // `|| 0`: sem tipo informado a condição vira 0 (limite comum), não null.
              '((tipo_agregado == "basaltico") || 0) ? (umidade_mistura_pct <= lim_umid_mistura_max_pct_basaltico ? 1 : 0) : (umidade_mistura_pct < lim_umid_mistura_max_pct ? 1 : 0)',
            norma: "DNIT 031/2024-ES §7.2.4 b) e Anexo E",
            nota:
              "1 = umidade da mistura abaixo do limite configurado (com agregado basáltico: até o limite " +
              "basáltico, inclusive); 0 = reprovada. Sem a " +
              "determinação fica vazio. Adicionado em 2026-10 (T-187).",
            tooltip:
              "DNIT 031/2024-ES §7.2.4 b): 1 = umidade da mistura abaixo do limite configurado (com agregado " +
              "basáltico: até o limite basáltico, inclusive); " +
              "0 = reprovada.",
          },
          { name: "hora_saida", label: "Hora de saída", tipo: "time" },
          { name: "local_aplicacao", label: "Local de aplicação", tipo: "text" },
        ],
      },
    },
  ],
  // Ficha de log repetitivo — sem cálculo agregado por submissão nesta
  // versão (Wave 2). `calcularLinhasLog()` opera direto sobre
  // `resultado_bruto.registros`, fora de `calcular()`/`spec.formulas`.
  formulas: [],
});
