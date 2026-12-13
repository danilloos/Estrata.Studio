import { z } from "@/lib/zod";

/**
 * Gates configuráveis (P4) — cascata tenant→obra, mesmo padrão de
 * `lib/fe_habilitada/` e `lib/limite_aceite/`.
 *
 * Autoridade: supabase/migrations/0061_gate_regra.sql + este schema.
 *
 * Escopo deliberadamente estreito: só as 4 AÇÕES NOMEADAS abaixo ficam
 * configuráveis, não a matriz inteira de transições de cada entidade
 * (reprovar/repetir/descartar ficha, desbloquear/liberar lote, cancelar
 * período continuam hardcoded nos respectivos status.ts).
 *
 * `exige_gestor` só é EFETIVO pra `bloquear_lote` — `validar_ficha`/`fechar_periodo`
 * têm piso de RLS fixo (`ficha_write`/`pm_write`) e `aprovar_dosagem` tem trigger
 * (migration 0161, DECISÃO-112: sempre só o admin do cliente); nenhum lê esta tabela; desligar o toggle
 * pra esses 2 não muda o INSERT/UPDATE real. `GATE_DEFAULTS[...].gestorConfiguravel`
 * marca essa distinção pra UI não oferecer um toggle que mentiria.
 */

export const GATE_CODES = [
  "validar_ficha",
  "bloquear_lote",
  "fechar_periodo",
  "aprovar_dosagem",
] as const;
export type GateCode = (typeof GATE_CODES)[number];

export const GATE_CODE_LABEL: Record<GateCode, string> = Object.freeze({
  validar_ficha: "Validar ficha",
  bloquear_lote: "Bloquear lote",
  fechar_periodo: "Fechar período",
  aprovar_dosagem: "Aprovar dosagem",
});

export interface GateEfetivo {
  exigeGestor: boolean;
  exigeJustificativa: boolean;
}

/**
 * Default = comportamento hardcoded ATUAL de cada domínio, preservado
 * exatamente pra ausência de configuração não mudar nada:
 *   - validar_ficha: `exigeJustificativaFicha` já incluía "validado".
 *   - bloquear_lote: `TRANSICOES_COM_JUSTIFICATIVA` já incluía as 2
 *     origens que levam a "bloqueado".
 *   - fechar_periodo: `exigeJustificativaPeriodo` já incluía "fechado".
 *   - aprovar_dosagem: mecanismo novo (não existia) — default sensato,
 *     não uma migração de comportamento anterior.
 *
 * `gestorConfiguravel: false` documenta o piso de RLS (ver header do
 * arquivo) — a UI usa esse flag pra não expor um toggle inefetivo.
 */
export const GATE_DEFAULTS: Record<
  GateCode,
  GateEfetivo & { gestorConfiguravel: boolean }
> = Object.freeze({
  validar_ficha: { exigeGestor: true, exigeJustificativa: true, gestorConfiguravel: false },
  bloquear_lote: { exigeGestor: false, exigeJustificativa: true, gestorConfiguravel: true },
  fechar_periodo: { exigeGestor: true, exigeJustificativa: true, gestorConfiguravel: false },
  aprovar_dosagem: { exigeGestor: true, exigeJustificativa: false, gestorConfiguravel: false },
});

export const GATE_REGRA_INPUT_SCHEMA = z.object({
  obraId: z.string().guid().nullable(),
  gateCode: z.enum(GATE_CODES),
  exigeGestor: z.boolean(),
  exigeJustificativa: z.boolean(),
});

export type GateRegraInput = z.infer<typeof GATE_REGRA_INPUT_SCHEMA>;

export interface GateRegraRow {
  id: string;
  tenant_id: string;
  obra_id: string | null;
  gate_code: GateCode;
  exige_gestor: boolean;
  exige_justificativa: boolean;
  criado_em: string;
  atualizado_em: string;
}

/**
 * Resolve a cascata tenant→obra pro gate: override da obra vence; sem
 * nenhuma linha configurada → default hardcoded do domínio (nunca null —
 * os call sites sempre têm uma decisão pra aplicar).
 */
export function resolverGateEfetivo(
  gateCode: GateCode,
  rows: Pick<GateRegraRow, "gate_code" | "obra_id" | "exige_gestor" | "exige_justificativa">[],
  obraId: string | null
): GateEfetivo {
  const doGate = rows.filter((r) => r.gate_code === gateCode);
  const override = obraId != null ? doGate.find((r) => r.obra_id === obraId) : undefined;
  const escolhido = override ?? doGate.find((r) => r.obra_id === null);
  if (escolhido) {
    return { exigeGestor: escolhido.exige_gestor, exigeJustificativa: escolhido.exige_justificativa };
  }
  const { exigeGestor, exigeJustificativa } = GATE_DEFAULTS[gateCode];
  return { exigeGestor, exigeJustificativa };
}
