"use server";

import { revalidatePath } from "next/cache";
import { podeCancelarRemessa, podeReceberRemessa, requireUser, SO_CONSULTA } from "@/lib/auth";
import { projetoDoEnvio, type ResultadoEnvio } from "@/lib/testemunho/envio";
import { decidirPeca } from "@/lib/testemunho/eventos";
import { darCiencia, registrarRecebimento } from "@/lib/testemunho/recebimento";
import { CIENCIA_SCHEMA, DECISAO_SCHEMA, RECEBIMENTO_SCHEMA } from "@/lib/testemunho/schema";

/** Recebimento de testemunhos (0245). Regras em `lib/testemunho/recebimento.ts`; o banco confere tudo de novo. */

const NAO_ENCONTRADO = "Envio não encontrado ou sem permissão.";

function atualizarTelas() {
  revalidatePath("/recebimento", "layout");
  revalidatePath("/sondagens", "layout");
  revalidatePath("/home");
}

/** Vem como FormData por causa da foto. */
export async function registrarRecebimentoAction(formData: FormData): Promise<ResultadoEnvio> {
  const user = await requireUser();
  const v = RECEBIMENTO_SCHEMA.safeParse({
    envioId: formData.get("envioId"),
    sondagemId: formData.get("sondagemId"),
    situacao: formData.get("situacao"),
    porQr: formData.get("porQr") === "true",
    observacao: formData.get("observacao") ?? "",
    motivo: formData.get("motivo") ?? "",
  });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Verifique os campos." };
  const projetoId = await projetoDoEnvio(v.data.envioId);
  if (!projetoId) return { ok: false, error: NAO_ENCONTRADO };
  if (!(await podeReceberRemessa(projetoId))) return { ok: false, error: SO_CONSULTA };

  const foto = formData.get("foto");
  const r = await registrarRecebimento(user.id, v.data, foto instanceof File && foto.size > 0 ? foto : null);
  if (r.ok) atualizarTelas();
  return r;
}

/** O gestor viu o aviso de peça danificada ou que não chegou. */
export async function darCienciaAction(envioId: string, recebimentoId: string): Promise<ResultadoEnvio> {
  await requireUser();
  const v = CIENCIA_SCHEMA.safeParse({ envioId, recebimentoId });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Verifique os campos." };
  const projetoId = await projetoDoEnvio(v.data.envioId);
  if (!projetoId) return { ok: false, error: NAO_ENCONTRADO };
  if (!(await podeCancelarRemessa(projetoId))) return { ok: false, error: "Só o gestor ou o administrador dá ciência do aviso." };

  const r = await darCiencia(v.data.recebimentoId);
  if (r.ok) atualizarTelas();
  return r;
}

/** O gestor decide sobre a peça danificada: ensaiar assim mesmo ou pedir nova extração (0246). */
export async function decidirPecaAction(envioId: string, recebimentoId: string, decisao: string, motivo: string): Promise<ResultadoEnvio> {
  await requireUser();
  const v = DECISAO_SCHEMA.safeParse({ envioId, recebimentoId, decisao, motivo });
  if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Verifique os campos." };
  const projetoId = await projetoDoEnvio(v.data.envioId);
  if (!projetoId) return { ok: false, error: NAO_ENCONTRADO };
  if (!(await podeCancelarRemessa(projetoId))) return { ok: false, error: "Só o gestor ou o administrador decide sobre a peça danificada." };

  const r = await decidirPeca(v.data.recebimentoId, v.data.decisao, v.data.motivo);
  if (r.ok) atualizarTelas();
  return r;
}
