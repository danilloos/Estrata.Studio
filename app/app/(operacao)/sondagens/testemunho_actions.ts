"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { requireUser, podeEscreverSondagem, podeReabrirTestemunho, SO_CONSULTA } from "@/lib/auth";
import { marcarExtraido, registrarFechamento, salvarProducao } from "@/lib/testemunho/dados";
import { projetoDoTestemunho, reabrirTestemunho } from "@/lib/testemunho/reabertura";
import { REABERTURA_SCHEMA } from "@/lib/testemunho/schema";

/** Dados da extração do testemunho (produção, extração, fechamento do furo). Regras em `lib/testemunho/dados.ts`. */

export interface TestemunhoActionState {
  ok: boolean;
  error?: string;
}

const UUID = z.string().guid();

const texto = (f: FormData, nome: string): string => {
  const v = f.get(nome);
  return typeof v === "string" ? v : "";
};

/** Permissão e id antes de qualquer leitura; devolve o erro pronto ou null. */
async function recusa(sondagemId: string): Promise<TestemunhoActionState | null> {
  await requireUser();
  if (!(await podeEscreverSondagem(sondagemId))) return { ok: false, error: SO_CONSULTA };
  if (!UUID.safeParse(sondagemId).success) return { ok: false, error: "Testemunho não identificado." };
  return null;
}

async function concluir(sondagemId: string, r: TestemunhoActionState): Promise<TestemunhoActionState> {
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(`/sondagens/${sondagemId}`);
  return { ok: true };
}

export async function salvarProducaoAction(sondagemId: string, formData: FormData): Promise<TestemunhoActionState> {
  const nao = await recusa(sondagemId);
  if (nao) return nao;
  return concluir(
    sondagemId,
    await salvarProducao(sondagemId, {
      dataCamada: texto(formData, "data_camada"),
      cargaNotaFiscal: texto(formData, "carga_nota_fiscal"),
      tracoDosagem: texto(formData, "traco_dosagem"),
    })
  );
}

export async function marcarExtraidoAction(sondagemId: string, formData: FormData): Promise<TestemunhoActionState> {
  const nao = await recusa(sondagemId);
  if (nao) return nao;
  return concluir(sondagemId, await marcarExtraido(sondagemId, texto(formData, "quando")));
}

export async function registrarFechamentoAction(sondagemId: string, formData: FormData): Promise<TestemunhoActionState> {
  const nao = await recusa(sondagemId);
  if (nao) return nao;
  return concluir(sondagemId, await registrarFechamento(sondagemId, texto(formData, "quando"), texto(formData, "material")));
}

/**
 * Reabrir testemunho extraído por engano (0232): só o gestor ou o administrador da concessão do testemunho, com motivo.
 * A mesma função de permissão decide o botão da tela; o banco confere de novo (papel, peça em remessa, motivo).
 */
export async function reabrirTestemunhoAction(sondagemId: string, formData: FormData): Promise<TestemunhoActionState> {
  await requireUser();
  if (!UUID.safeParse(sondagemId).success) return { ok: false, error: "Testemunho não identificado." };
  const projetoId = await projetoDoTestemunho(sondagemId);
  if (!projetoId) return { ok: false, error: "Testemunho não encontrado ou sem permissão." };
  if (!(await podeReabrirTestemunho(projetoId))) return { ok: false, error: "Só o gestor ou o administrador reabre um testemunho." };
  const motivo = REABERTURA_SCHEMA.safeParse({ motivo: texto(formData, "motivo") });
  if (!motivo.success) return { ok: false, error: motivo.error.issues[0]?.message ?? "Informe o motivo da reabertura." };
  return concluir(sondagemId, await reabrirTestemunho(sondagemId, motivo.data.motivo));
}
