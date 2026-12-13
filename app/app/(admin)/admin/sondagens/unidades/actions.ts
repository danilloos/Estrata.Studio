"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { ehNomeHachura } from "@/lib/domain/sondagem/hachuras";
import { NEGADO, type AdminActionState } from "@/lib/admin/_shared";
import { autorizar, podeAdministrar } from "@/lib/auth";
import {
  arquivarUnidade,
  atualizarUnidade,
  concessaoVisivel,
  criarUnidade,
  reordenarUnidades,
  restaurarCatalogoPadrao,
} from "@/lib/sondagem/unidades_admin";

/**
 * Actions do catálogo de unidades geotécnicas — T-193 Task 10, SPECS §Sondagens §3.6.
 * Invariante de `lib/admin/_shared.ts`: contexto pelo client RLS, concessão alvo
 * visível ao autor, só então escrita (client RLS; a transação de reordenar usa a
 * conexão do dono, ver `reordenarUnidades`).
 */

const uuid = z.string().guid();
const GRUPOS = ["pavimento", "aterro", "transportado", "residual", "saprolito", "rocha"] as const;

const dadosSchema = z.object({
  nome: z.string().trim().min(1, "Informe o nome.").max(80, "Máximo de 80 caracteres."),
  grupo: z.enum(GRUPOS),
  cor_hex: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Cor no formato #RRGGBB."),
  hachura: z
    .string()
    .trim()
    .nullable()
    .transform((h) => h || null)
    .refine((h) => h === null || ehNomeHachura(h), "Hachura desconhecida."),
});
const novaSchema = dadosSchema.extend({
  codigo: z.string().regex(/^[a-z0-9_]{1,40}$/, "Use minúsculas, números e _ (até 40)."),
});

async function guarda(projetoId: unknown): Promise<{ tenantId: string; projetoId: string } | null> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return null;
  const id = uuid.safeParse(projetoId);
  if (!id.success) return null;
  if (!(await concessaoVisivel(id.data))) return null;
  return { tenantId: ctx!.tenantId, projetoId: id.data };
}

function erroCampos(e: z.ZodError): AdminActionState {
  const fieldErrors: Record<string, string> = {};
  for (const i of e.issues) fieldErrors[String(i.path[0] ?? "")] ??= i.message;
  return { ok: false, error: e.issues[0]?.message ?? "Dados inválidos.", fieldErrors };
}

const fim = (r: { ok: boolean; error?: string }): AdminActionState => {
  if (r.ok) revalidatePath("/admin/sondagens/unidades");
  return r.ok ? { ok: true } : { ok: false, error: r.error };
};

export async function reordenarUnidadesAction(projetoId: string, ids: string[]): Promise<AdminActionState> {
  const g = await guarda(projetoId);
  if (!g) return NEGADO;
  const lista = z.array(uuid).max(500).safeParse(ids);
  if (!lista.success) return { ok: false, error: "Lista de ordenação inválida." };
  return fim(await reordenarUnidades(g.projetoId, lista.data));
}

export async function criarUnidadeAction(projetoId: string, input: unknown): Promise<AdminActionState> {
  const g = await guarda(projetoId);
  if (!g) return NEGADO;
  const p = novaSchema.safeParse(input);
  if (!p.success) return erroCampos(p.error);
  return fim(await criarUnidade(g.tenantId, g.projetoId, p.data));
}

export async function atualizarUnidadeAction(projetoId: string, id: string, input: unknown): Promise<AdminActionState> {
  const g = await guarda(projetoId);
  if (!g) return NEGADO;
  if (!uuid.safeParse(id).success) return { ok: false, error: "Unidade inválida." };
  const p = dadosSchema.safeParse(input);
  if (!p.success) return erroCampos(p.error);
  return fim(await atualizarUnidade(g.projetoId, id, p.data));
}

export async function arquivarUnidadeAction(projetoId: string, id: string): Promise<AdminActionState> {
  const g = await guarda(projetoId);
  if (!g) return NEGADO;
  if (!uuid.safeParse(id).success) return { ok: false, error: "Unidade inválida." };
  return fim(await arquivarUnidade(g.projetoId, id));
}

export async function restaurarPadraoAction(
  projetoId: string
): Promise<AdminActionState & { adicionadas?: number; reativadas?: string[] }> {
  const g = await guarda(projetoId);
  if (!g) return NEGADO;
  const r = await restaurarCatalogoPadrao(g.tenantId, g.projetoId);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/admin/sondagens/unidades");
  return { ok: true, adicionadas: r.adicionadas, reativadas: r.reativadas };
}
