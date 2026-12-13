"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { MAX_BYTES_COTA } from "@/lib/domain/sondagem/cota";
import { concessaoVisivel } from "@/lib/sondagem/unidades_admin";
import {
  analisarCota,
  importarCota,
  recalcularCotas,
  type RelatorioCota,
  type ResultadoImportacao,
} from "@/lib/sondagem/cota_malha";

/**
 * Importação de cota do terreno por marco — T-193 Task 10, SPECS §Sondagens §3.9.
 * Dois passos, os dois enviando o ARQUIVO: a confirmação relê e reanalisa o CSV
 * no servidor, nunca confia num relatório devolvido pelo cliente.
 * Admin do tenant + concessão visível pela RLS antes de qualquer leitura/escrita.
 */

const NEGADO = { ok: false as const, error: "Sem permissão para esta operação." };

const entrada = z.object({
  projetoId: z.string().guid(),
  fonte: z.enum(["mdt_anadem", "topografia_projeto"]),
  fonteRef: z
    .string()
    .trim()
    .max(200, "Referência da fonte: até 200 caracteres.")
    .transform((s) => s || null),
});

async function preparar(fd: FormData) {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return NEGADO;
  const p = entrada.safeParse({
    projetoId: fd.get("projetoId"),
    fonte: fd.get("fonte"),
    fonteRef: fd.get("fonteRef") ?? "",
  });
  if (!p.success) return { ok: false as const, error: p.error.issues[0]?.message ?? "Dados inválidos." };
  const arquivo = fd.get("arquivo");
  if (!(arquivo instanceof File) || arquivo.size === 0) return { ok: false as const, error: "Escolha um arquivo CSV." };
  if (!/\.(csv|txt)$/i.test(arquivo.name)) return { ok: false as const, error: "Envie um arquivo .csv (ou .txt)." };
  if (arquivo.size > MAX_BYTES_COTA) return { ok: false as const, error: "Arquivo acima de 10 MB." };
  if (!(await concessaoVisivel(p.data.projetoId))) return NEGADO;
  return {
    ok: true as const,
    ...p.data,
    tenantId: ctx!.tenantId,
    bytes: new Uint8Array(await arquivo.arrayBuffer()),
  };
}

export async function analisarCotaAction(
  fd: FormData
): Promise<{ ok: true; relatorio: RelatorioCota } | { ok: false; error: string }> {
  const p = await preparar(fd);
  if (!p.ok) return p;
  return analisarCota(p.projetoId, p.fonte, p.bytes);
}

export async function importarCotaAction(
  fd: FormData
): Promise<{ ok: true; resultado: ResultadoImportacao } | { ok: false; error: string }> {
  const p = await preparar(fd);
  if (!p.ok) return p;
  const r = await importarCota(p.projetoId, p.tenantId, p.fonte, p.fonteRef, p.bytes);
  if (r.ok) revalidatePath("/admin/sondagens/cota-malha");
  return r;
}

/** Nova tentativa do recálculo (função SQL) sem reenviar o arquivo; mesmas guardas. */
export async function recalcularCotasAction(
  projetoId: string
): Promise<{ ok: true; furosAtualizados: number } | { ok: false; error: string }> {
  const ctx = await autorizar();
  if (!podeAdministrar(ctx) || !ctx!.tenantId) return NEGADO;
  const id = z.string().guid().safeParse(projetoId);
  if (!id.success) return { ok: false, error: "Dados inválidos." };
  if (!(await concessaoVisivel(id.data))) return NEGADO;
  const r = await recalcularCotas(id.data);
  if (r.ok) revalidatePath("/admin/sondagens/cota-malha");
  return r;
}
