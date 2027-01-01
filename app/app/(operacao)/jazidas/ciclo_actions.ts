"use server";

import { podeEscrever, podeGerirJazida, SO_CONSULTA } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import {
  ETAPA_FORM_SCHEMA,
  buildEtapaPayload,
  EVIDENCIA_FORM_SCHEMA,
  buildEvidenciaPayload,
  NC_FORM_SCHEMA,
  buildNcPayload,
  ANALISE_FORM_SCHEMA,
  buildAnalisePayload,
} from "@/lib/jazida_ciclo/schema";
import {
  createEtapa,
  updateEtapa,
  liberarEtapa,
  upsertEvidencia,
  createNc,
  updateNc,
  createAnalise,
} from "@/lib/jazida_ciclo/queries";
import { erroDeCampo } from "@/lib/form/field-errors";
import type { NotaDetalhe, SugestaoAutomatica } from "@/lib/domain/jazida_viabilidade/tipos";

/**
 * Server actions do ciclo de vida da jazida (T-122a) — espelha
 * `app/app/(operacao)/jazidas/actions.ts` (mesmo padrão `erroDeCampo` +
 * `revalidatePath`), em arquivo próprio porque o domínio é outro (mig 0063
 * vs 0042) e o arquivo original já tem 164 linhas.
 */
export interface EtapaActionState {
  ok: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function criarEtapaAction(input: unknown): Promise<EtapaActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = ETAPA_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<EtapaActionState>(parsed.error);

  const payload = buildEtapaPayload(parsed.data);
  const result = await createEtapa(payload);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${parsed.data.jazida_id}`);
  return { ok: true, id: result.id };
}

export async function atualizarEtapaAction(
  id: string,
  jazidaId: string,
  input: unknown
): Promise<EtapaActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = ETAPA_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<EtapaActionState>(parsed.error);

  const payload = buildEtapaPayload(parsed.data);
  const result = await updateEtapa(id, payload);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${jazidaId}`);
  return { ok: true, id };
}

export async function liberarEtapaAction(
  id: string,
  jazidaId: string
): Promise<EtapaActionState> {
  if (!(await podeGerirJazida())) return { ok: false, error: "Só o administrador do cliente libera etapa." };
  const result = await liberarEtapa(id);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${jazidaId}`);
  return { ok: true, id };
}

export interface EvidenciaActionState {
  ok: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function salvarEvidenciaAction(input: unknown): Promise<EvidenciaActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = EVIDENCIA_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<EvidenciaActionState>(parsed.error);

  const payload = buildEvidenciaPayload(parsed.data);
  const result = await upsertEvidencia(payload);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${parsed.data.jazida_id}`);
  return { ok: true };
}

export interface NcActionState {
  ok: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function criarNcAction(input: unknown): Promise<NcActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = NC_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<NcActionState>(parsed.error);

  const payload = buildNcPayload(parsed.data);
  const result = await createNc(payload);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${parsed.data.jazida_id}`);
  return { ok: true, id: result.id };
}

export async function atualizarNcAction(
  id: string,
  jazidaId: string,
  input: unknown
): Promise<NcActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = NC_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<NcActionState>(parsed.error);

  const payload = buildNcPayload(parsed.data);
  const result = await updateNc(id, jazidaId, payload);
  if (!result.ok) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${jazidaId}`);
  return { ok: true, id };
}

export interface AnaliseActionState {
  ok: boolean;
  id?: string;
  error?: string;
  fieldErrors?: Record<string, string>;
}

/**
 * `notaDetalhe`/`sugestaoAutomatica` não passam por `safeParse` — não são
 * input de usuário digitado, são a saída determinística de
 * `calcularViabilidade` (motor puro T-120) rodado no client com os MESMOS
 * tipos TS. Validar contra um schema Zod duplicaria o contrato que o motor
 * já garante em compile-time.
 */
export async function criarAnaliseAction(
  input: unknown,
  notaDetalhe: NotaDetalhe | null,
  sugestaoAutomatica: SugestaoAutomatica | null
): Promise<AnaliseActionState> {
  if (!(await podeGerirJazida())) return { ok: false, error: "Só o administrador do cliente registra análise." };
  const parsed = ANALISE_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return erroDeCampo<AnaliseActionState>(parsed.error);

  const payload = buildAnalisePayload(parsed.data, notaDetalhe, sugestaoAutomatica);
  const result = await createAnalise(payload);
  if (result.error) return { ok: false, error: result.error };

  revalidatePath(`/jazidas/${parsed.data.jazida_id}`);
  return { ok: true, id: result.id };
}
