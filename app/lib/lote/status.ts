/**
 * Helpers de status do lote de usinagem (T-15) + máquina de estados (T-16.x).
 *
 * Os 4 status canônicos vêm do enum `lote_status` em DB (migration 0003):
 *   'rascunho' | 'valido' | 'bloqueado' | 'liberado'
 *
 * São **literalmente compatíveis** com `StatusBadgeStatus`
 * (components/ui/StatusBadge) — basta passar o valor direto para
 * `<StatusBadge status={lote.status} />`.
 *
 * Alinhamento com StatusBadge:
 *   rascunho  → neutral  ("Rascunho")
 *   valido    → success  ("Válido")
 *   bloqueado → danger   ("Bloqueado")
 *   liberado  → success  ("Liberado")
 *
 * Semântica operacional (migration 0003 + T-14 motor de regras):
 *   rascunho  : lote recém-cadastrado, valores aferidos ainda não confirmados
 *   valido    : dentro da tolerância (|teor_aferido − teor_projeto| ≤ 0,3 p.p.)
 *   bloqueado : fora da tolerância — exige justificativa técnica
 *   liberado  : bloqueado com justificativa aceita, liberado para aplicação
 *
 * Observação: o motor T-14 produz um status intermediário `atencao` (warning)
 * quando o delta está em zona de atenção (> 80% do limite). Esse status NÃO
 * está no enum do DB — ele é derivado em runtime pela UI a partir do par
 * (teor_projeto, teor_aferido). Na listagem, persiste-se apenas o status do
 * enum; `atencao` aparece só no detalhe (T-16 via `toleranciaTeor`) como
 * rótulo complementar ao status persistido (`valido` + badge "Atenção").
 */

import { isOneOf } from "@/lib/domain/lista";

export type LoteStatus = "rascunho" | "valido" | "bloqueado" | "liberado";

/** Lista canônica — ordem de exibição em filtros/selects. */
export const LOTE_STATUSES: readonly LoteStatus[] = [
  "rascunho",
  "valido",
  "bloqueado",
  "liberado",
] as const;

/**
 * T-250 fatia 3 (DECISÃO-73): ciclo do lote novo da usina, SEPARADO do status de
 * qualidade. Deriva de `lote_usinagem.fechado_em` (nulo = aberto). Lote antigo
 * (sem `codigo`) não tem ciclo.
 */
export type LoteCiclo = "aberto" | "fechado";
export const LOTE_CICLO_LABEL: Readonly<Record<LoteCiclo, string>> = { aberto: "Aberto", fechado: "Fechado" };

export function cicloDoLote(codigo: string | null, fechadoEm: string | null): LoteCiclo | null {
  if (!codigo) return null;
  return fechadoEm ? "fechado" : "aberto";
}

/**
 * Typeguard — valida que uma string arbitrária (vinda do DB, form, query)
 * é um LoteStatus canônico. Use para impedir status inválidos entrarem no DB
 * ou serem renderizados como badge.
 */
export function isLoteStatus(value: string): value is LoteStatus {
  return isOneOf(LOTE_STATUSES, value);
}

// ----------------------------------------------------------------------------
// T-16.x — Máquina de estados do lote
// ----------------------------------------------------------------------------

/**
 * Transições de status permitidas (T-16.x).
 *
 * Regra: cada estado atual lista para quais estados pode ir. Tudo que não
 * está aqui é rejeitado pela server action (e pelo DB não impede — o enum
 * aceita qualquer troca — então o gate de transição fica em código).
 *
 * Justificativa operacional:
 *   rascunho  → valido, bloqueado  (1ª aferição confirmada ou rejeitada)
 *   valido    → bloqueado          (re-análise detectou problema)
 *   bloqueado → valido, liberado   (corrigido OU liberado c/ justificativa)
 *   liberado  → (terminal)         (ultrapassou o fluxo de qualidade)
 *
 * Impraticável neste slice:
 *   - qualquer → rascunho (estado inicial só no INSERT; voltar faria sentido
 *     só se estivéssemos editando teores, o que exige fluxo separado).
 *   - pular estados (rascunho → liberado faria bypass da checagem do motor).
 */
export const LOTE_TRANSICOES: Readonly<Record<LoteStatus, readonly LoteStatus[]>> =
  Object.freeze({
    rascunho: Object.freeze(["valido", "bloqueado"] as const),
    valido: Object.freeze(["bloqueado"] as const),
    bloqueado: Object.freeze(["valido", "liberado"] as const),
    liberado: Object.freeze([] as const),
  });

/**
 * Transições que exigem `justificativa` preenchida (migration 0003:52).
 *
 * `bloqueado` exige motivação técnica (ex.: Δ fora da tolerância, anomalia
 * de produção). `liberado` exige justificativa de dispensa (lote bloqueado
 * mas autorizado para aplicação por decisão de engenharia).
 *
 * `valido` não exige — é o estado " OK " esperado.
 */
export const TRANSICOES_COM_JUSTIFICATIVA: ReadonlySet<
  `${LoteStatus}→${LoteStatus}`
> = new Set([
  "rascunho→bloqueado",
  "valido→bloqueado",
  "bloqueado→liberado",
]);

/**
 * É uma transição permitida pela máquina de estados?
 */
export function isTransicaoPermitida(
  de: LoteStatus,
  para: LoteStatus
): boolean {
  return LOTE_TRANSICOES[de].includes(para);
}

/**
 * A transição exige `justificativa` preenchida?
 *
 * Use na UI para mostrar/ocultar o `<textarea>` condicionalmente e na
 * server action para validar antes do UPDATE.
 *
 * P4: `para === "bloqueado"` (cobre as 2 origens `rascunho`/`valido`,
 * ambas já exigiam igual) é configurável via `gate_regra` (gate
 * `bloquear_lote`) — `gate` é passado pelo caller quando resolvido; sem
 * ele, cai no `Set` hardcoded abaixo. `bloqueado→liberado` não é gate
 * configurável (ação "liberar", não "bloquear").
 */
export function exigeJustificativa(
  de: LoteStatus,
  para: LoteStatus,
  gate?: { exigeJustificativa: boolean }
): boolean {
  if (para === "bloqueado" && gate) return gate.exigeJustificativa;
  return TRANSICOES_COM_JUSTIFICATIVA.has(`${de}→${para}`);
}

/**
 * Rótulos pt-BR das ações de transição (botões na UI).
 *
 * Verbos no imperativo, alinhados com o vocabulário de pavimentação.
 */
export const ACAO_LABEL: Readonly<Record<LoteStatus, string>> =
  Object.freeze({
    rascunho: "Reabrir rascunho",
    valido: "Marcar como válido",
    bloqueado: "Bloquear lote",
    liberado: "Liberar lote",
  });
