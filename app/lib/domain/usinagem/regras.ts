/**
 * Motor de regras de usinagem (T-14).
 *
 * Serviço puro TypeScript — sem React, sem SQL, sem IO. Cada regra expõe
 * um `CalcResultado` (contrato direto com CalcPopover/T-05) ou um
 * `DecisaoRegra` (para regras que produzem status de lote).
 *
 * Constantes em `./constants.ts` (tolerâncias marcadas como provisórias).
 * Formatadores pt-BR em `../format.ts`.
 *
 * Spec canônica: Handoff.md §"Planos consolidados" (T-14) + Design handoff
 * README §7 (regra de tolerância e exemplo de memória de cálculo).
 */

import {
  formatDecimal,
  formatMassa,
  formatPercent,
  formatPontosPercentuais,
  formatHoras,
} from "../format";
import type { CalcResultado, DecisaoRegra, StatusLote } from "../types";
import {
  ATENCAO_REUSO_FRACAO,
  ATENCAO_TEMPERATURA_FRACAO,
  ATENCAO_TEOR_FRACAO,
  NORMA_DOSAGEM_CBUQ,
  NORMA_TEMPERATURA_MISTURA,
  NORMA_TOLERANCIA_TEOR,
  TOLERANCIA_TEOR_PP,
} from "./constants";

// ──────────────────────────────────────────────────────────────────────
// 1. Teor real — calc puro
// ──────────────────────────────────────────────────────────────────────

export interface TeorRealInput {
  /** Massa de ligante (CAP/emulsão) em kg. */
  massaCap: number;
  /** Massa total do lote em kg. */
  massaTotal: number;
}

/**
 * Teor real de ligante = (Massa CAP ÷ Massa total) × 100.
 *
 * Exemplo canônico (README §7 / CalcPopover default): massaCap=5200,
 * massaTotal=100000 → 5,20%.
 *
 * @throws nunca — retorna value="—" se massaTotal ≤ 0 ou inputs inválidos.
 */
export function teorReal({ massaCap, massaTotal }: TeorRealInput): CalcResultado {
  const teor =
    Number.isFinite(massaCap) && Number.isFinite(massaTotal) && massaTotal > 0
      ? (massaCap / massaTotal) * 100
      : NaN;

  return {
    value: formatPercent(teor),
    formula: "Teor real = (Massa CAP ÷ Massa total) × 100",
    vars: [
      { label: "Massa CAP", value: formatMassa(massaCap) },
      { label: "Massa total", value: formatMassa(massaTotal) },
    ],
    norm: NORMA_DOSAGEM_CBUQ,
  };
}

// ──────────────────────────────────────────────────────────────────────
// 2. Tolerância de teor — decisão (bloqueia lote)
// ──────────────────────────────────────────────────────────────────────

export interface ToleranciaTeorInput {
  /** Teor de projeto (alvo da dosagem), escala 0-100 (ex.: 5,0). */
  teorProjeto: number;
  /** Teor aferido em campo/laboratório, escala 0-100 (ex.: 5,2). */
  teorAferido: number;
  /**
   * Fase 4 (limites de aceite): tolerância efetiva em p.p. resolvida da
   * config tenant→obra (`lib/limite_aceite`). Omitida = default normativo
   * `TOLERANCIA_TEOR_PP`. A config só pode APERTAR (validação na escrita),
   * então qualquer valor injetado aqui já é ≤ o normativo.
   */
  toleranciaPP?: number;
}

/**
 * Decisão de tolerância do teor de ligante.
 *
 * Regra (tolerância do teor de ligante): bloqueia quando `|teor_aferido − teor_projeto| >
 * tolerância` (normativa default, ou a efetiva da config Fase 4 se
 * injetada). Zona de atenção: delta > 80% do limite acende status
 * `atencao` (warning, não bloqueia).
 */
export function toleranciaTeor({
  teorProjeto,
  teorAferido,
  toleranciaPP,
}: ToleranciaTeorInput): DecisaoRegra {
  const limite = toleranciaPP ?? TOLERANCIA_TEOR_PP;
  const delta = Math.abs(teorAferido - teorProjeto);
  const limiteAtencao = limite * ATENCAO_TEOR_FRACAO;

  let status: StatusLote;
  if (delta > limite) status = "bloqueado";
  else if (delta > limiteAtencao) status = "atencao";
  else status = "valido";

  return {
    status,
    calc: {
      value: formatPontosPercentuais(delta),
      formula: `Δ = |Teor aferido − Teor projeto| ≤ ${formatDecimal(
        limite
      )} p.p.`,
      vars: [
        { label: "Teor de projeto", value: formatPercent(teorProjeto) },
        { label: "Teor aferido", value: formatPercent(teorAferido) },
        { label: "Tolerância (norma)", value: formatPontosPercentuais(limite) },
      ],
      norm: NORMA_TOLERANCIA_TEOR,
    },
    detalhe:
      status === "bloqueado"
        ? `Fora da tolerância: Δ=${formatDecimal(delta)} p.p. > ${formatDecimal(
            limite
          )} p.p. (${NORMA_TOLERANCIA_TEOR}). Lote bloqueado.`
        : status === "atencao"
        ? `Próximo do limite: Δ=${formatDecimal(delta)} p.p. (atenção a partir de ${formatDecimal(
            limiteAtencao
          )} p.p.).`
        : `Dentro da tolerância: Δ=${formatDecimal(delta)} p.p. ≤ ${formatDecimal(
            limite
          )} p.p.`,
  };
}

// ──────────────────────────────────────────────────────────────────────
// 2.5. Faixa de temperatura da mistura — decisão (bloqueia lote)
// ──────────────────────────────────────────────────────────────────────

export interface ToleranciaTemperaturaInput {
  /** Temperatura da mistura aferida na usinagem, em °C. */
  temperaturaMistura: number;
  /** Temperatura de projeto do traço (`projeto_dosagem.temperatura_alvo`); null = traço sem ela. */
  temperaturaProjeto: number | null;
  /** Tolerância ± °C sobre a temperatura de projeto — limite efetivo `temperatura_mistura.tol_c`. */
  tolC: number;
  /** Mínimo para compactar, em °C — limite efetivo `temperatura_mistura.compactacao_min_c`. */
  compactacaoMinC: number;
  /** Teto em °C quando o traço não tem temperatura de projeto — `temperatura_mistura.teto_sem_alvo_c` (DECISÃO-54). */
  tetoSemAlvoC: number;
}

/** Aviso quando o traço não tem temperatura de projeto (DECISÃO-52). */
export const AVISO_TRACO_SEM_TEMPERATURA =
  "Traço sem temperatura de projeto — preencha no projeto de dosagem";

/**
 * Decisão da temperatura de usinagem (T-105, PDF ENG PAV §2.5; regra nova
 * T-227 S3a.4 / DECISÃO-52): temperatura de projeto do traço ± `tolC`, e
 * reprova abaixo de `compactacaoMinC`. Sem temperatura de projeto, confere só
 * o intervalo [mínimo, teto] e acrescenta o aviso (DECISÃO-54). Zona de atenção: dentro da faixa, a menos de
 * `ATENCAO_TEMPERATURA_FRACAO` da largura de qualquer borda.
 */
export function toleranciaTemperatura({
  temperaturaMistura,
  temperaturaProjeto,
  tolC,
  compactacaoMinC,
  tetoSemAlvoC,
}: ToleranciaTemperaturaInput): DecisaoRegra {
  const temperaturaFmt = `${formatDecimal(temperaturaMistura, 1)} °C`;
  const minFmt = `${formatDecimal(compactacaoMinC, 0)} °C`;
  const abaixoDoMinimo = temperaturaMistura < compactacaoMinC;

  if (temperaturaProjeto === null) {
    // DECISÃO-54: sem alvo vale o intervalo [mínimo, teto]; fora dele reprova, dentro é válido com aviso.
    const tetoFmt = `${formatDecimal(tetoSemAlvoC, 0)} °C`;
    const acimaDoTeto = temperaturaMistura > tetoSemAlvoC;
    return {
      status: abaixoDoMinimo || acimaDoTeto ? "bloqueado" : "valido",
      calc: {
        value: temperaturaFmt,
        formula: `${minFmt} ≤ Temperatura da mistura ≤ ${tetoFmt}`,
        vars: [
          { label: "Temperatura da mistura", value: temperaturaFmt },
          { label: "Mínimo de compactação", value: minFmt },
          { label: "Teto sem temperatura de projeto", value: tetoFmt },
        ],
        norm: NORMA_TEMPERATURA_MISTURA,
      },
      detalhe: `${
        abaixoDoMinimo
          ? `Abaixo do mínimo: ${temperaturaFmt} < ${minFmt}. Lote bloqueado.`
          : acimaDoTeto
          ? `Acima do teto: ${temperaturaFmt} > ${tetoFmt}. Lote bloqueado.`
          : `Entre o mínimo de ${minFmt} e o teto de ${tetoFmt}.`
      } ${AVISO_TRACO_SEM_TEMPERATURA}.`,
    };
  }

  const minimo = temperaturaProjeto - tolC;
  const maximo = temperaturaProjeto + tolC;
  const margemAtencao = (maximo - minimo) * (1 - ATENCAO_TEMPERATURA_FRACAO);

  let status: StatusLote;
  if (abaixoDoMinimo || temperaturaMistura < minimo || temperaturaMistura > maximo) {
    status = "bloqueado";
  } else if (
    temperaturaMistura < minimo + margemAtencao ||
    temperaturaMistura > maximo - margemAtencao
  ) {
    status = "atencao";
  } else {
    status = "valido";
  }

  const faixaFmt = `${formatDecimal(minimo, 0)}–${formatDecimal(maximo, 0)} °C`;
  const projetoFmt = `${formatDecimal(temperaturaProjeto, 0)} °C`;
  const tolFmt = `${formatDecimal(tolC, 0)} °C`;

  return {
    status,
    calc: {
      value: temperaturaFmt,
      formula: `${projetoFmt} − ${tolFmt} ≤ Temperatura da mistura ≤ ${projetoFmt} + ${tolFmt}, e ≥ ${minFmt}`,
      vars: [
        { label: "Temperatura da mistura", value: temperaturaFmt },
        { label: "Temperatura de projeto", value: projetoFmt },
        { label: "Tolerância", value: `± ${tolFmt}` },
        { label: "Mínimo de compactação", value: minFmt },
      ],
      norm: NORMA_TEMPERATURA_MISTURA,
    },
    detalhe:
      status === "bloqueado"
        ? abaixoDoMinimo
          ? `Abaixo do mínimo de compactação: ${temperaturaFmt} < ${minFmt}. Lote bloqueado.`
          : `Fora da faixa: ${temperaturaFmt} não está entre ${faixaFmt}. Lote bloqueado.`
        : status === "atencao"
        ? `Próximo do limite da faixa (${faixaFmt}).`
        : `Dentro da faixa: ${faixaFmt}.`,
  };
}

// ──────────────────────────────────────────────────────────────────────
// 3. Balanço de massa de CAP — deriva massa esperada do teor
// ──────────────────────────────────────────────────────────────────────

export interface BalancoMassaCAPInput {
  /** Massa total do lote em kg. */
  massaTotal: number;
  /** Teor de projeto (%), escala 0-100. */
  teorProjeto: number;
  /** (Opcional) Massa de CAP informada pela NF-e/entrada, para validação. */
  massaCapInformada?: number;
}

/**
 * Balanço de massa de CAP: dada a massa total do lote e o teor de projeto,
 * qual deve ser a massa de CAP?
 *
 * Fórmula: Massa CAP = (Teor ÷ 100) × Massa total.
 *
 * Se `massaCapInformada` for fornecida, ela entra como variável adicional
 * para comparação manual (o CalcPopover exibe o valor esperado como
 * `value`; a divergência com a informada é avaliada pela regra de
 * tolerância, se aplicável).
 */
export function balancoMassaCAP({
  massaTotal,
  teorProjeto,
  massaCapInformada,
}: BalancoMassaCAPInput): CalcResultado {
  const massaCapEsperada =
    Number.isFinite(massaTotal) && Number.isFinite(teorProjeto)
      ? (teorProjeto / 100) * massaTotal
      : NaN;

  const vars = [
    { label: "Teor de projeto", value: formatPercent(teorProjeto) },
    { label: "Massa total", value: formatMassa(massaTotal) },
  ];
  if (massaCapInformada !== undefined && Number.isFinite(massaCapInformada)) {
    vars.push({
      label: "Massa CAP informada",
      value: formatMassa(massaCapInformada),
    });
  }

  return {
    value: formatMassa(massaCapEsperada),
    formula: "Massa CAP = (Teor de projeto ÷ 100) × Massa total",
    vars,
    norm: NORMA_DOSAGEM_CBUQ,
  };
}

// ──────────────────────────────────────────────────────────────────────
// 4. Produtividade — calc puro (BI-oriented, mas entra no motor)
// ──────────────────────────────────────────────────────────────────────

export interface ProdutividadeInput {
  /** Massa total produzida em kg. */
  massaTotal: number;
  /** Duração da usinagem em horas. */
  duracaoHoras: number;
}

/**
 * Produtividade de usinagem em toneladas por hora.
 *
 * Fórmula: Produtividade = (Massa total ÷ 1000) ÷ Tempo.
 *
 * Sem norma vinculada (BI/indicador operacional, não normativo).
 */
export function produtividade({
  massaTotal,
  duracaoHoras,
}: ProdutividadeInput): CalcResultado {
  const prod =
    Number.isFinite(massaTotal) &&
    Number.isFinite(duracaoHoras) &&
    duracaoHoras > 0
      ? massaTotal / 1000 / duracaoHoras
      : NaN;

  return {
    // Quando inválido, só "—" (consistente com teorReal/balancoMassaCAP;
    // o popover ainda mostra Massa/Tempo nos vars, mantendo contexto).
    value: Number.isFinite(prod) ? `${formatDecimal(prod)} t/h` : "—",
    formula: "Produtividade = (Massa total ÷ 1000) ÷ Tempo de usinagem",
    vars: [
      { label: "Massa total", value: formatMassa(massaTotal) },
      { label: "Tempo de usinagem", value: formatHoras(duracaoHoras) },
    ],
    // sem `norm` — popover omite badge
  };
}

// ──────────────────────────────────────────────────────────────────────
// 5. Reuso de RAP — decisão (bloqueia lote quando excede disponível)
// ──────────────────────────────────────────────────────────────────────

export interface ValidaReusoRapInput {
  /** Massa total disponível na pilha (volume × densidade do último
   *  levantamento), em toneladas. */
  massaDisponivel: number;
  /** Soma de quantidade_usinada_t dos lotes já vinculados a esta pilha
   *  (excluindo o lote corrente, que está sendo criado), em toneladas. */
  massaConsumida: number;
  /** quantidade_usinada_t do lote sendo criado, em toneladas. */
  massaNovoLote: number;
}

/**
 * Decisão de reuso de RAP.
 *
 * Regra (operacional, sem norma vinculada): bloqueia quando
 * `massaNovoLote > max(0, massaDisponivel − massaConsumida)`. Zona de
 * atenção: consumo acumulado + novo lote ultrapassa `ATENCAO_REUSO_FRACAO`
 * (80%) do disponível, mas ainda dentro do limite físico → status `atencao`.
 *
 * Conservação de inventário físico, não regra normativa PAV — o
 * `CalcResultado` não carrega `norm` (popover omite badge).
 *
 * @throws nunca — entradas NaN/Infinity devolvem status `bloqueado` com
 *         detalhe explicativo (defesa contra bug upstream).
 */
export function validaReusoRap({
  massaDisponivel,
  massaConsumida,
  massaNovoLote,
}: ValidaReusoRapInput): DecisaoRegra {
  // Defesa: inputs inválidos bloqueiam (não lança — caller decide).
  if (
    ![massaDisponivel, massaConsumida, massaNovoLote].every(Number.isFinite)
  ) {
    return {
      status: "bloqueado",
      calc: {
        value: "—",
        formula: "Disponível − Consumido − Novo lote ≥ 0",
        vars: [
          { label: "Disponível", value: "—" },
          { label: "Consumido", value: "—" },
          { label: "Novo lote", value: "—" },
        ],
      },
      detalhe:
        "Valores inválidos (NaN/Infinity) na comparação de reuso RAP.",
    };
  }

  const restante = Math.max(0, massaDisponivel - massaConsumida);
  const ocupacaoApos = massaDisponivel > 0
    ? (massaConsumida + massaNovoLote) / massaDisponivel
    : 1; // sem disponível conhecido → qualquer consumo = 100%
  const limiteAtencao = ATENCAO_REUSO_FRACAO;

  let status: StatusLote;
  if (massaNovoLote > restante) status = "bloqueado";
  else if (ocupacaoApos > limiteAtencao) status = "atencao";
  else status = "valido";

  return {
    status,
    calc: {
      value: formatMassaT(restante),
      formula: "Disponível = Volume × Densidade − SUM(lotes vinculados)",
      vars: [
        { label: "Massa disponível", value: formatMassaT(massaDisponivel) },
        { label: "Massa já consumida", value: formatMassaT(massaConsumida) },
        { label: "Massa do novo lote", value: formatMassaT(massaNovoLote) },
        {
          label: "Saldo após este lote",
          value: formatMassaT(restante - massaNovoLote),
        },
      ],
    },
    detalhe:
      status === "bloqueado"
        ? `Excede disponibilidade: novo lote ${formatMassaT(
            massaNovoLote
          )} > saldo ${formatMassaT(restante)}.`
        : status === "atencao"
        ? `Próximo do limite: ocupação passará de ${(ocupacaoApos * 100).toFixed(
            0
          )}% da pilha.`
        : `Dentro da disponibilidade: restam ${formatMassaT(
            restante - massaNovoLote
          )} após este lote.`,
  };
}

/**
 * Formata massa em toneladas (inputs já em t, sem conversão kg→t).
 *
 * Diferente de `formatMassa` (que sufixa "kg") — T-21 trabalha com
 * `quantidade_usinada_t` (toneladas) e volume×densidade (t/m³·m³ = t).
 */
function formatMassaT(t: number): string {
  if (!Number.isFinite(t)) return "—";
  return `${formatDecimal(t, 2)} t`;
}
