/**
 * Máquina de estados do Projeto de Dosagem (P4) — mecanismo NOVO, a coluna
 * `status` existia desde a mig 0006 (CHECK `rascunho|valido|aprovado|obsoleto`
 * + `aprovado_por`/`aprovado_em`) mas nunca era escrita fora do default
 * `rascunho` (nenhuma action/UI de transição existia até aqui).
 *
 * Espelha o padrão de `lib/lote/status.ts` (T-16.x): mapa de transições +
 * `exigeJustificativa`. A justificativa de `aprovado` vem de `lib/gate/` (gate
 * `aprovar_dosagem`); a PERMISSÃO de aprovar não é configurável desde a
 * migration 0161 (T-272 F3, DECISÃO-112, só admin do cliente): `podeAprovarDosagem` em `lib/auth.ts`.
 */

import { isOneOf } from "@/lib/domain/lista";

export type DosagemStatus = "rascunho" | "valido" | "aprovado" | "obsoleto";

export const DOSAGEM_STATUSES: readonly DosagemStatus[] = [
  "rascunho",
  "valido",
  "aprovado",
  "obsoleto",
] as const;

export function isDosagemStatus(value: string): value is DosagemStatus {
  return isOneOf(DOSAGEM_STATUSES, value);
}

/**
 * Transições permitidas:
 *   rascunho → valido, obsoleto     (estudo revisado, ou descartado cedo)
 *   valido   → aprovado, obsoleto   (aprovação de engenharia, ou superado)
 *   aprovado → obsoleto             (só sai por obsolescência — nunca volta)
 *   obsoleto → (terminal)
 */
export const DOSAGEM_TRANSICOES: Readonly<Record<DosagemStatus, readonly DosagemStatus[]>> =
  Object.freeze({
    rascunho: Object.freeze(["valido", "obsoleto"] as const),
    valido: Object.freeze(["aprovado", "obsoleto"] as const),
    aprovado: Object.freeze(["obsoleto"] as const),
    obsoleto: Object.freeze([] as const),
  });

/**
 * T-255 (decisão do dono, 2026-12-01): dosagem aprovada ou obsoleta é só leitura —
 * mudar exige nova revisão. Mesma lista da trava no banco
 * (`fn_dosagem_so_leitura`, migration 0142; paridade em `status_paridade_sql.test.ts`).
 */
export const DOSAGEM_SO_LEITURA: readonly DosagemStatus[] = ["aprovado", "obsoleto"] as const;

export const MSG_DOSAGEM_SO_LEITURA =
  "Dosagem aprovada ou obsoleta é só leitura: para mudar, crie uma nova revisão.";

/** 0250: a mesma frase do gatilho que trava o ligante e o teor depois do primeiro lote. */
export const MSG_DOSAGEM_TEOR_TRAVADO = "Esta receita já tem lote: o ligante e o teor não mudam. Crie uma nova revisão.";

export function dosagemSoLeitura(status: string): boolean {
  return isOneOf(DOSAGEM_SO_LEITURA, status);
}

export function podeTransitarDosagem(atual: DosagemStatus, destino: DosagemStatus): boolean {
  return DOSAGEM_TRANSICOES[atual].includes(destino);
}

export const DOSAGEM_ACAO_LABEL: Readonly<Record<DosagemStatus, string>> = Object.freeze({
  rascunho: "Reabrir rascunho",
  valido: "Marcar como válida",
  aprovado: "Aprovar dosagem",
  obsoleto: "Marcar como obsoleta",
});

/**
 * `destino === "aprovado"` é o único gate configurável (justificativa do gate
 * `aprovar_dosagem`) — `gate` vem de `getGateEfetivo`, sem ele cai no
 * default `GATE_DEFAULTS.aprovar_dosagem.exigeJustificativa` (false).
 * `obsoleto` sempre exige justificativa (superar um estudo é decisão de
 * engenharia, mesmo espírito de "descartado" em ficha) — não é gate.
 */
export function exigeJustificativaDosagem(
  destino: DosagemStatus,
  gate?: { exigeJustificativa: boolean }
): boolean {
  if (destino === "aprovado") return gate?.exigeJustificativa ?? false;
  return destino === "obsoleto";
}
