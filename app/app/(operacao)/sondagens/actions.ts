"use server";

import { revalidatePath } from "next/cache";
import type { ZodType } from "zod";
import { z, msgTipo } from "@/lib/zod";
import { requireUser, getActiveObraContext, podeEscrever, podeEscreverSondagem, SO_CONSULTA } from "@/lib/auth";
import { fieldErrorsFrom } from "@/lib/form/field-errors";
import { logger } from "@/lib/logger";
import {
  CAMADA_FORM_SCHEMA,
  DCP_FORM_SCHEMA,
  MANOBRA_FORM_SCHEMA,
  NA_FORM_SCHEMA,
  SONDAGEM_FORM_SCHEMA,
  SPT_FORM_SCHEMA,
} from "@/lib/sondagem/schema";
import {
  ajustarCamada,
  conferirSondagem,
  createSondagem,
  excluirSondagem,
  salvarCamadas,
  salvarDcp,
  salvarManobras,
  salvarNa,
  salvarSpt,
  updateSondagem,
} from "@/lib/sondagem/queries";

export interface SondagemActionState {
  ok: boolean;
  id?: string;
  /** Código gravado pelo banco (o testemunho pode ter sido gerado ou ser o reservado escolhido). */
  codigo?: string;
  error?: string;
  /** Chave = caminho completo do zod (`posicao.km`, `0.prof_ate_m`), para o form mapear por campo. */
  fieldErrors?: Record<string, string>;
  avisos?: string[];
  /** Conferência recusada: um motivo por item (`error` traz os mesmos, juntos). */
  motivos?: string[];
  /** Só ao salvar camadas: id gravado de cada linha, na ordem do formulário. */
  camadaIds?: string[];
}

/** Como `erroDeCampo`, mas com o caminho completo: a posição e as linhas das filhas são aninhadas. */
function invalido(error: z.ZodError): SondagemActionState {
  return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsFrom(error.issues) };
}

function revalidar(id?: string) {
  revalidatePath("/sondagens");
  if (id) revalidatePath(`/sondagens/${id}`);
}

export async function criarSondagemAction(input: unknown): Promise<SondagemActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = SONDAGEM_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  await requireUser();
  // A concessão vem do contexto da obra ativa no servidor, nunca do formulário.
  const { projetoId } = await getActiveObraContext();
  if (!projetoId) return { ok: false, error: "Selecione uma obra com concessão para cadastrar sondagens." };

  const r = await createSondagem(projetoId, parsed.data);
  if (r.error) {
    return { ok: false, error: r.error, avisos: r.avisos, fieldErrors: r.campo ? { [r.campo]: r.error } : undefined };
  }
  revalidar();
  return { ok: true, id: r.id, codigo: r.codigo, avisos: r.avisos };
}

export async function salvarSondagemAction(id: string, input: unknown): Promise<SondagemActionState> {
  if (!(await podeEscreverSondagem(id))) return { ok: false, error: SO_CONSULTA };
  const parsed = SONDAGEM_FORM_SCHEMA.safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  await requireUser();
  const r = await updateSondagem(id, parsed.data);
  if (!r.ok) {
    return { ok: false, error: r.error, avisos: r.avisos, fieldErrors: r.campo ? { [r.campo]: r.error ?? "" } : undefined };
  }
  revalidar(id);
  return { ok: true, id, avisos: r.avisos };
}

/** Substituição integral de uma lista de filhas: valida o array inteiro, depois grava. */
async function salvarLista<S extends ZodType>(
  id: string,
  input: unknown,
  schema: S,
  gravar: (id: string, linhas: z.infer<S>[]) => Promise<{ ok: boolean; error?: string; avisos?: string[]; camadaIds?: string[] }>
): Promise<SondagemActionState> {
  if (!(await podeEscreverSondagem(id))) return { ok: false, error: SO_CONSULTA };
  const parsed = z.array(schema).safeParse(input);
  if (!parsed.success) return invalido(parsed.error);

  await requireUser();
  const r = await gravar(id, parsed.data);
  if (!r.ok) return { ok: false, error: r.error };
  revalidar(id);
  return { ok: true, id, avisos: r.avisos, ...(r.camadaIds ? { camadaIds: r.camadaIds } : {}) };
}

export async function salvarCamadasAction(id: string, input: unknown): Promise<SondagemActionState> {
  return salvarLista(id, input, CAMADA_FORM_SCHEMA, salvarCamadas);
}

export async function salvarSptAction(id: string, input: unknown): Promise<SondagemActionState> {
  return salvarLista(id, input, SPT_FORM_SCHEMA, salvarSpt);
}

export async function salvarNaAction(id: string, input: unknown): Promise<SondagemActionState> {
  return salvarLista(id, input, NA_FORM_SCHEMA, salvarNa);
}

export async function salvarManobrasAction(id: string, input: unknown): Promise<SondagemActionState> {
  return salvarLista(id, input, MANOBRA_FORM_SCHEMA, salvarManobras);
}

export async function salvarDcpAction(id: string, input: unknown): Promise<SondagemActionState> {
  return salvarLista(id, input, DCP_FORM_SCHEMA, salvarDcp);
}

export async function conferirSondagemAction(id: string): Promise<SondagemActionState> {
  await requireUser();
  if (!(await podeEscreverSondagem(id))) return { ok: false, error: SO_CONSULTA };
  const r = await conferirSondagem(id);
  if (!r.ok) return { ok: false, error: r.motivos.join(" "), motivos: r.motivos };
  revalidar(id);
  return { ok: true, id };
}

const JUSTIFICATIVA = z
  .string()
  .trim()
  .max(500, "A justificativa deve ter no máximo 500 caracteres.")
  .optional()
  .transform((v) => v || undefined);

/** `justificativa` não tem coluna: vai, com os ids, para o log da exclusão (como nos anexos). */
export async function excluirSondagemAction(id: string, justificativa?: string): Promise<SondagemActionState> {
  if (!(await podeEscreverSondagem(id))) return { ok: false, error: SO_CONSULTA };
  const j = JUSTIFICATIVA.safeParse(justificativa);
  if (!j.success) return { ok: false, error: j.error.issues[0]?.message ?? "Justificativa inválida." };

  const user = await requireUser();
  const r = await excluirSondagem(id);
  if (!r.ok) return { ok: false, error: r.error };
  logger.info({ sondagemId: id, userId: user.id, justificativa: j.data }, "[sondagem.excluirSondagem] sondagem excluída");
  revalidar();
  return { ok: true };
}

const AJUSTE_CAMADA = z.object({
  camadaId: z.string().guid("Camada inválida."),
  unidade_id: z.string().guid("Unidade inválida.").nullable(),
  lente: z.boolean({ error: msgTipo("Lente inválida.", "Lente inválida.") }),
});

/** Ajuste manual da correlação no perfil longitudinal (§Sondagens §6): unidade + lente de UMA camada. */
export async function ajustarCamadaAction(
  camadaId: string,
  patch: { unidade_id: string | null; lente: boolean }
): Promise<SondagemActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = AJUSTE_CAMADA.safeParse({ camadaId, ...(patch ?? {}) });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados inválidos." };

  await requireUser();
  const { unidade_id, lente } = parsed.data;
  const r = await ajustarCamada(parsed.data.camadaId, { unidade_id, lente });
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/sondagens/perfil");
  revalidar(r.sondagemId);
  return r.avisos ? { ok: true, id: camadaId, avisos: r.avisos } : { ok: true, id: camadaId };
}
