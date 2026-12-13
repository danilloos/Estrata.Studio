"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { requireUser } from "@/lib/auth";
import {
  salvarLimiteAceite,
  removerLimiteAceite,
  getValoresBaseLimite,
  restaurarCampoLimite,
  listHistoricoLimite,
} from "@/lib/limite_aceite/queries";
import type { HistoricoLimiteItem } from "@/lib/limite_aceite/queries";
import { after } from "next/server";
import { criarJobRecalculo, processarFilaRecalculo, listarJobsRecentes, filaPendenteDoUsuario } from "@/lib/ficha/recalculo_job";
import type { RecalculoJob } from "@/lib/ficha/recalculo_job";
import type { LimiteTipo } from "@/lib/limite_aceite/schema";
import { isLimiteTipo, LIMITE_NORMATIVO_DEFAULTS } from "@/lib/limite_aceite/schema";
import {
  salvarFeHabilitada,
  removerFeHabilitada,
} from "@/lib/fe_habilitada/queries";
import type { FeHabilitadaWriteResult } from "@/lib/fe_habilitada/queries";
import { salvarGateRegra, removerGateRegra } from "@/lib/gate/queries";
import type { GateWriteResult } from "@/lib/gate/queries";

// T-224 F4 (item 14): ids e escopo vêm do cliente — uuid conferido antes do banco.
const ID_SCHEMA = z.string().guid();
const LIMITE_ARGS_SCHEMA = z.object({
  obraId: z.string().guid().nullable(),
  tipo: z.string(),
  valores: z.record(z.string(), z.number().finite()),
});
const ENTRADA_INVALIDA = { ok: false, error: "Dados inválidos." } as const;

/**
 * Server Actions dos Limites de Aceite (Fase 4). Padrão do repo (T-61.2):
 * SEM useActionState — estado manual no painel; aqui só o contrato.
 */

export type LimiteActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export async function salvarLimiteAceiteAction(args: {
  obraId: string | null;
  tipo: string;
  valores: Record<string, number>;
  justificativa: string;
}): Promise<LimiteActionState> {
  await requireUser();
  const parsed = LIMITE_ARGS_SCHEMA.safeParse(args);
  if (!parsed.success) return ENTRADA_INVALIDA;
  const justificativa = typeof args.justificativa === "string" ? args.justificativa.trim() : "";
  if (justificativa.length < 1 || justificativa.length > 2000) {
    return {
      ok: false,
      error: "Informe a justificativa (até 2000 caracteres).",
      fieldErrors: { justificativa: "Justificativa obrigatória (1 a 2000 caracteres)." },
    };
  }
  if (!isLimiteTipo(parsed.data.tipo)) {
    return { ok: false, error: "Tipo de limite inválido." };
  }
  const result = await salvarLimiteAceite({
    obraId: parsed.data.obraId,
    tipo: parsed.data.tipo as LimiteTipo,
    valores: parsed.data.valores,
    justificativa,
  });
  if (!result.ok) return result;
  revalidatePath("/admin/plano-controle");
  revalidatePath("/lotes");
  revalidatePath("/ensaios_campo");
  return result;
}

export async function removerLimiteAceiteAction(
  id: string
): Promise<LimiteActionState> {
  await requireUser();
  if (!ID_SCHEMA.safeParse(id).success) return ENTRADA_INVALIDA;
  const result = await removerLimiteAceite(id);
  if (result.ok) revalidatePath("/admin/plano-controle");
  return result;
}

/**
 * Tabela "Calibração de fichas" (T-227 S2.2, DECISÃO-47): edição, restauração
 * e histórico por campo. Mesma checagem das demais actions desta página
 * (`requireUser`); a regra "obra só aperta" vive em `salvarLimiteAceite`.
 */
const escopoCampoSchema = z
  .object({
    obraId: z.string().guid().nullable(),
    tipo: z.string().refine(isLimiteTipo, "Tipo de limite inválido."),
    campo: z.string().min(1),
  })
  .refine((v) => isLimiteTipo(v.tipo) && Object.hasOwn(LIMITE_NORMATIVO_DEFAULTS[v.tipo], v.campo), {
    message: "Campo não pertence ao tipo.",
    path: ["campo"],
  });

const salvarCampoSchema = z.intersection(
  escopoCampoSchema,
  z.object({
    valor: z.number().finite(),
    justificativa: z.string().trim().min(1).max(2000),
  })
);

function erroDe(e: z.ZodError): LimiteActionState {
  const fieldErrors: Record<string, string> = {};
  for (const i of e.issues) fieldErrors[String(i.path[0] ?? "_")] ??= i.message;
  return { ok: false, error: "Verifique os campos.", fieldErrors };
}

export async function salvarCampoLimiteAction(args: {
  obraId: string | null;
  tipo: string;
  campo: string;
  valor: number;
  justificativa: string;
}): Promise<LimiteActionState> {
  await requireUser();
  const p = salvarCampoSchema.safeParse(args);
  if (!p.success) return erroDe(p.error);
  const tipo = p.data.tipo as LimiteTipo;
  const base = await getValoresBaseLimite(p.data.obraId, tipo);
  const result = await salvarLimiteAceite({
    obraId: p.data.obraId,
    tipo,
    valores: { ...base, [p.data.campo]: p.data.valor },
    justificativa: p.data.justificativa,
  });
  if (!result.ok) return result;
  revalidatePath("/admin/plano-controle");
  return result;
}

export async function restaurarCampoLimiteAction(args: {
  obraId: string | null;
  tipo: string;
  campo: string;
}): Promise<LimiteActionState> {
  await requireUser();
  const p = escopoCampoSchema.safeParse(args);
  if (!p.success) return erroDe(p.error);
  const result = await restaurarCampoLimite({
    obraId: p.data.obraId,
    tipo: p.data.tipo as LimiteTipo,
    campo: p.data.campo,
  });
  if (!result.ok) return result;
  revalidatePath("/admin/plano-controle");
  return result;
}

export async function historicoLimiteAction(args: {
  obraId: string | null;
  tipo: string;
}): Promise<HistoricoLimiteItem[]> {
  await requireUser();
  if (!isLimiteTipo(args.tipo)) return [];
  if (args.obraId !== null && !z.string().guid().safeParse(args.obraId).success) return [];
  return listHistoricoLimite(args.tipo, args.obraId);
}

export type RecalculoState = { ok: true; jobId: string } | { ok: false; error: string };

/**
 * Pede o recálculo das fichas NÃO terminais afetadas por um limite salvo (T-227 S2.5,
 * DECISÃO-48): cria o job `pendente`, agenda o processador com `after()` e responde na hora.
 * Permissão e tenant vêm de `criarJobRecalculo` (RLS + `podeAdministrar`).
 */
export async function recalcularFichasAbertasAction(args: {
  obraId: string | null;
  tipo: string;
}): Promise<RecalculoState> {
  await requireUser();
  const p = z
    .object({
      obraId: z.string().guid().nullable(),
      tipo: z.string().refine(isLimiteTipo, "Tipo de limite inválido."),
    })
    .safeParse(args);
  if (!p.success) return { ok: false, error: "Escopo ou tipo inválido." };
  const r = await criarJobRecalculo({ obraId: p.data.obraId, tipo: p.data.tipo as LimiteTipo });
  if (!r.ok) return { ok: false, error: r.erro };
  const { id, tenant_id, solicitado_por } = r.job;
  // O processador roda com o JWT de quem pediu e só toca nos pedidos dele (DECISÃO-49 e).
  after(async () => {
    await processarFilaRecalculo(tenant_id, solicitado_por);
    revalidatePath("/fichas");
  });
  return { ok: true, jobId: id };
}

/** Jobs de recálculo recentes do escopo (faixa de andamento da tela de calibração). */
export async function listarRecalculosAction(args: { obraId: string | null }): Promise<RecalculoJob[]> {
  await requireUser();
  const p = z.object({ obraId: z.string().guid().nullable() }).safeParse(args);
  if (!p.success) return [];
  let jobs: RecalculoJob[];
  try {
    jobs = await listarJobsRecentes(p.data.obraId);
  } catch {
    return [];
  }
  // Fila presa (reinício, job morto): quem está na tela dispara o processador (DECISÃO-49 d).
  try {
    const fila = await filaPendenteDoUsuario();
    if (fila) {
      after(async () => {
        await processarFilaRecalculo(fila.tenantId, fila.userId);
        revalidatePath("/fichas");
      });
    }
  } catch {
    // a checagem da fila não derruba a listagem
  }
  return jobs;
}

/**
 * Actions de habilitação de FE por obra (P3). Mesmo contrato fino das
 * demais actions desta página — validação real vive em `lib/fe_habilitada`.
 */
export async function salvarFeHabilitadaAction(args: {
  obraId: string | null;
  feCode: string;
  habilitada: boolean;
}): Promise<FeHabilitadaWriteResult> {
  await requireUser();
  const result = await salvarFeHabilitada(args);
  if (result.ok) {
    revalidatePath("/admin/plano-controle");
    revalidatePath("/fichas/nova");
  }
  return result;
}

export async function removerFeHabilitadaAction(
  id: string
): Promise<FeHabilitadaWriteResult> {
  await requireUser();
  if (!ID_SCHEMA.safeParse(id).success) return ENTRADA_INVALIDA;
  const result = await removerFeHabilitada(id);
  if (result.ok) {
    revalidatePath("/admin/plano-controle");
    revalidatePath("/fichas/nova");
  }
  return result;
}

/**
 * Actions de gates configuráveis (P4). Mesmo contrato fino das demais
 * actions desta página — validação real vive em `lib/gate`.
 */
export async function salvarGateRegraAction(args: {
  obraId: string | null;
  gateCode: string;
  exigeGestor: boolean;
  exigeJustificativa: boolean;
}): Promise<GateWriteResult> {
  await requireUser();
  const result = await salvarGateRegra(args);
  if (result.ok) revalidatePath("/admin/plano-controle");
  return result;
}

export async function removerGateRegraAction(id: string): Promise<GateWriteResult> {
  await requireUser();
  if (!ID_SCHEMA.safeParse(id).success) return ENTRADA_INVALIDA;
  const result = await removerGateRegra(id);
  if (result.ok) revalidatePath("/admin/plano-controle");
  return result;
}
