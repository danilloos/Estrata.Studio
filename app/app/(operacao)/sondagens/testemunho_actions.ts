"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { requireUser, podeEscreverSondagem, SO_CONSULTA } from "@/lib/auth";
import { marcarExtraido, registrarFechamento, salvarProducao } from "@/lib/testemunho/dados";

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
