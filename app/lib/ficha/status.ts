/**
 * State machine do Ficha de Ensaio (T-40.0).
 *
 * Autoridade: schema SQL em
 *   supabase/migrations/0006_fase_i_lab.sql (CHECK constraint status)
 *   supabase/migrations/0017_fase_i_fichas.sql (RLS refine validador)
 *
 * 7 status canônicos:
 *   rascunho  → em_coleta  → em_ensaio  → validado
 *                                    ↘    ↘   reprovado
 *                                     ↘    ↘   repetido
 *                                  (qualquer) → descartado
 *
 * Proxy de papel:
 *   - operador = qualquer membro da obra (user_has_obra OK)
 *   - validador = is_tenant_admin() OU user_is_gestor_for_obra(obra_id)
 *
 * Justificativas obrigatórias (≥20 chars):
 *   → descartado, reprovado, repetido (decisões de gestão/qualidade)
 *
 * Espelha padrão de `lib/trecho/status.ts` (PERIODO_TRANSICOES T-29.B).
 */

import type { StatusBadgeStatus } from "@/lib/domain/types";
import { isOneOf } from "@/lib/domain/lista";

// ----------------------------------------------------------------------------
// Status canônico (7 valores — CHECK constraint em 0006)
// ----------------------------------------------------------------------------

export type FichaStatus =
  | "rascunho"
  | "em_coleta"
  | "em_ensaio"
  | "validado"
  | "reprovado"
  | "repetido"
  | "descartado";

export const FICHA_STATUSES: readonly FichaStatus[] = [
  "rascunho",
  "em_coleta",
  "em_ensaio",
  "validado",
  "reprovado",
  "repetido",
  "descartado",
] as const;

export const FICHA_STATUS_LABEL: Readonly<Record<FichaStatus, string>> =
  Object.freeze({
    rascunho: "Rascunho",
    em_coleta: "Em coleta",
    em_ensaio: "Em ensaio",
    validado: "Validado",
    reprovado: "Reprovado",
    repetido: "Repetido",
    descartado: "Descartado",
  });

export function isFichaStatus(value: string): value is FichaStatus {
  return isOneOf(FICHA_STATUSES, value);
}

/** Fichas que se ligam a um lote de usinagem (T-227 S4.8, DECISÃO-66): entram na média do lote. */
export const FE_CODES_COM_LOTE: readonly string[] = ["FE20", "FE22"];

/** Frase única de recusa para FE que não liga lote (montada a partir da lista). */
export const MSG_SO_FE_COM_LOTE = `Só as fichas ${FE_CODES_COM_LOTE.join(" e ")} se ligam a um lote.`;

export function feLigaLote(feCode: string): boolean {
  return FE_CODES_COM_LOTE.includes(feCode.trim().toUpperCase());
}

/** Fichas de mistura asfáltica que podem dizer qual é o traço (DECISÃO-474; opcional). */
export const FE_CODES_COM_TRACO: readonly string[] = ["FE18", "FE19", "FE20", "FE21", "FE22", "FE33", "FE34"];

export function feLigaTraco(feCode: string): boolean {
  return FE_CODES_COM_TRACO.includes(feCode.trim().toUpperCase());
}

// ----------------------------------------------------------------------------
// Estados terminais (T-40.B Phase 1 — GradeFicha read-only gate)
// ----------------------------------------------------------------------------

/**
 * Estados terminais — ficha não aceita mais edição de body.
 *
 * Após `validado`/`reprovado`/`repetido`, apenas transições de validação
 * (reabertura) podem retomar a edição. `descartado` é sink (sem volta).
 *
 * RLS `ficha_write` (mig 0017) é o gate autoritativo server-side. Esta
 * função duplica a regra client-side para UX (inputs disabled em vez de
 * erro 403 ao salvar). Defense in depth — mesmo que RLS seja a última
 * defesa, a UI deve desabilitar antes.
 *
 * Espelha padrão T-29.B (`isPeriodoTransicional`/state machine).
 */
export const FICHA_STATUS_TERMINAIS: readonly string[] = [
  "validado",
  "reprovado",
  "repetido",
  "descartado",
];

export function isFichaStatusTerminal(status: string): boolean {
  return FICHA_STATUS_TERMINAIS.includes(status);
}

// ----------------------------------------------------------------------------
// Parecer técnico (4 valores — CHECK constraint em 0006)
// ----------------------------------------------------------------------------

export type FichaParecer =
  | "aprovado"
  | "reprovado"
  | "repetir"
  | "em_analise";

export const FICHA_PARECERES: readonly FichaParecer[] = [
  "aprovado",
  "reprovado",
  "repetir",
  "em_analise",
] as const;

export const FICHA_PARECER_LABEL: Readonly<Record<FichaParecer, string>> =
  Object.freeze({
    aprovado: "Aprovado",
    reprovado: "Reprovado",
    repetir: "Repetir",
    em_analise: "Em análise",
  });

export function isFichaParecer(value: string): value is FichaParecer {
  return isOneOf(FICHA_PARECERES, value);
}

// ----------------------------------------------------------------------------
// Máquina de transições (state machine)
// ----------------------------------------------------------------------------

/**
 * Transições permitidas no `ficha_en_saio.status`.
 *
 * Autoridade: trigger DB + RLS (0017) + UI. RLS bloqueia mudanças para status
 * terminais de validação (`validado`, `reprovado`, `repetido`) sem papel de
 * validador (admin OU gestor obra). O TS reflete essa regra.
 *
 *   rascunho  → [em_coleta, em_ensaio, descartado]
 *   em_coleta → [rascunho, em_ensaio, descartado]
 *   em_ensaio → [rascunho, validado, reprovado, repetido, descartado]
 *   validado  → [reprovado, repetido]        (reabertura por divergência)
 *   reprovado → [repetido]                   (reensaiar)
 *   repetido  → [em_ensaio]                  (nova rodada)
 *   descartado→ []                           (terminal)
 *
 * `descartado` é sink (qualquer origem pode descartar, terminal sem volta).
 */
export const FICHA_TRANSICOES: Readonly<
  Record<FichaStatus, readonly FichaStatus[]>
> = Object.freeze({
  rascunho: ["em_coleta", "em_ensaio", "descartado"],
  em_coleta: ["rascunho", "em_ensaio", "descartado"],
  em_ensaio: ["rascunho", "validado", "reprovado", "repetido", "descartado"],
  validado: ["reprovado", "repetido"],
  reprovado: ["repetido"],
  repetido: ["em_ensaio"],
  descartado: [],
});

/**
 * Rótulo pt-BR para cada destino de transição (botão na UI).
 */
export const FICHA_ACAO_LABEL: Readonly<Record<FichaStatus, string>> =
  Object.freeze({
    rascunho: "Reabrir como rascunho",
    em_coleta: "Iniciar coleta",
    em_ensaio: "Enviar para ensaio",
    validado: "Validar ficha",
    reprovado: "Reprovar ficha",
    repetido: "Repetir ensaio",
    descartado: "Descartar ficha",
  });

// ----------------------------------------------------------------------------
// Helpers de transição
// ----------------------------------------------------------------------------

/**
 * Verifica se a transição `atual → destino` é permitida pela máquina.
 */
export function podeTransitarFicha(
  atual: FichaStatus,
  destino: FichaStatus
): boolean {
  return FICHA_TRANSICOES[atual].includes(destino);
}

/**
 * Transições que exigem justificativa técnica (textarea obrigatória).
 *
 *   → descartado, reprovado, repetido, validado
 *
 * Decisões de gestão/qualidade — trilha para auditoria contratual.
 * `validado` entrou em 2026-08-29 (decisão do usuário): DS §6.3 já listava
 * "validar ficha" como ação irreversível que precisa de `ConfirmDialog`
 * (`SPECS-Pavicycle.studio.md §DS-Studio §6.3`), mas a state machine não
 * exigia justificativa — gap fechado alinhando com bloquear
 * lote/reprovar ficha/cancelar período (todas já exigiam).
 * Outras transições (rascunho → em_coleta, etc.) são diretas.
 *
 * P4: `validado` é a única das 4 configurável via `gate_regra` (gate
 * `validar_ficha`) — `gate` é passado pelo caller (`updateFichaStatus`)
 * quando resolvido; sem ele, cai no default hardcoded abaixo (mesmo
 * valor de `GATE_DEFAULTS.validar_ficha.exigeJustificativa`). As outras
 * 3 (`descartado`/`reprovado`/`repetido`) não são gate configurável.
 */
export function exigeJustificativaFicha(
  destino: FichaStatus,
  gate?: { exigeJustificativa: boolean }
): boolean {
  if (destino === "validado" && gate) return gate.exigeJustificativa;
  return (
    destino === "descartado" ||
    destino === "reprovado" ||
    destino === "repetido" ||
    destino === "validado"
  );
}

/**
 * Transições que exigem papel de validador (admin OU gestor obra).
 *
 * Espelha regra RLS `ficha_write` WITH CHECK em 0017 (destino) e o trigger
 * `fn_ficha_trava_final` em 0162 (origem final). Movimentar para
 * `validado`, `reprovado`, ou `repetido` é decisão de validação — operador
 * comum só pode descartar e mover entre rascunho/em_coleta/em_ensaio.
 *
 * `UserContext` é o shape mínimo necessário:
 *   - `is_tenant_admin: boolean`
 *   - `is_gestor_obra: boolean` (já pré-resolvido pelo caller)
 */
export interface UserContext {
  readonly is_tenant_admin: boolean;
  readonly is_gestor_obra: boolean;
}

export function exigeValidador(destino: FichaStatus): boolean {
  return (
    destino === "validado" ||
    destino === "reprovado" ||
    destino === "repetido"
  );
}

/** Validador = admin da organização OU gestor da obra (mesma regra de `fn_ficha_trava_final`, 0162). */
export function ehValidadorFicha(user: UserContext): boolean {
  return user.is_tenant_admin || user.is_gestor_obra;
}

/**
 * Exige validador quando o DESTINO é de validação OU a ORIGEM é status final
 * (T-272 F4, DECISÃO-108/109): reabrir ficha finalizada (`repetido → em_ensaio`)
 * e qualquer mudança a partir de validado/reprovado/repetido/descartado são
 * só de gestor/admin. Espelha o trigger `fn_ficha_trava_final` (0162).
 */
export function exigeValidadorNaTransicao(
  atual: FichaStatus,
  destino: FichaStatus
): boolean {
  return exigeValidador(destino) || isFichaStatusTerminal(atual);
}

export function podeTransitarFichaComRole(
  atual: FichaStatus,
  destino: FichaStatus,
  user: UserContext
): boolean {
  if (!podeTransitarFicha(atual, destino)) return false;
  if (!exigeValidadorNaTransicao(atual, destino)) return true;
  return ehValidadorFicha(user);
}

/**
 * "Devolver para correção": quem valida manda a ficha em ensaio de volta a rascunho, com motivo. Não reprova e não abre
 * NC. Quem preenche também volta a própria ficha a rascunho, mas isso não é devolução e não pede motivo.
 */
export function ehDevolucao(atual: FichaStatus, destino: FichaStatus, validador: boolean): boolean {
  return validador && atual === "em_ensaio" && destino === "rascunho";
}

export const ROTULO_DEVOLVER = "Devolver para correção";

/** Título do motivo gravado na ficha: a coluna é uma só e guarda o texto da última decisão. */
export function tituloDoMotivo(status: FichaStatus): string {
  switch (status) {
    case "reprovado":
      return "Motivo da reprovação";
    case "repetido":
      return "Motivo da repetição";
    case "descartado":
      return "Motivo do descarte";
    case "validado":
      return "Justificativa da validação";
    default:
      return "Motivo da última decisão";
  }
}

// ----------------------------------------------------------------------------
// Conversão para StatusBadge (UI)
// ----------------------------------------------------------------------------

/**
 * Mapa `FichaStatus` → `StatusBadgeStatus` para a listagem.
 *
 *   rascunho   → rascunho (cinza)
 *   em_coleta  → em-execucao (azul)
 *   em_ensaio  → em-execucao (azul)
 *   validado   → aprovado (verde)
 *   reprovado  → reprovado (vermelho)
 *   repetido   → atencao (amarelo)
 *   descartado → bloqueado (escuro)
 */
export function fichaToBadgeStatus(status: FichaStatus): StatusBadgeStatus {
  switch (status) {
    case "rascunho":
      return "rascunho";
    case "em_coleta":
    case "em_ensaio":
      return "em-execucao";
    case "validado":
      return "aprovado";
    case "reprovado":
      return "reprovado";
    case "repetido":
      return "atencao";
    case "descartado":
      return "bloqueado";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}
