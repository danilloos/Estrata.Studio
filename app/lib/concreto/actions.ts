"use server";

import { revalidatePath } from "next/cache";
import { requireUser, getActiveObraContext, podeEscreverConcessao, podePreencherFicha, obraDaFicha, SO_CONSULTA } from "@/lib/auth";
import { fieldErrorsOf } from "@/lib/form/field-errors";
import { LIGACAO_SCHEMA, MOLDAGEM_SCHEMA, SOLTAR_SCHEMA } from "./schema";
import { criarMoldagem, fichaDoCilindro, ligarCilindro, soltarCilindro } from "./queries";

export type MoldagemActionState =
  | { ok: true; id: string; codigo: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

export type LigacaoActionState = { ok: true } | { ok: false; error?: string; fieldErrors?: Record<string, string> } | null;

const ROTA = "/concreto";
const SEM_PERMISSAO_FICHA = "Você não tem permissão para preencher esta ficha, ou a ficha não foi encontrada.";

/** Cadastra a moldagem e os cilindros na obra ativa. Quem escreve na concessão cadastra (a mesma função da tela). */
export async function criarMoldagemAction(_prev: MoldagemActionState, formData: FormData): Promise<NonNullable<MoldagemActionState>> {
  await requireUser();
  const parsed = MOLDAGEM_SCHEMA.safeParse({
    peca: formData.get("peca"),
    dataMoldagem: formData.get("dataMoldagem"),
    horaMoldagem: formData.get("horaMoldagem"),
    fckMpa: formData.get("fckMpa"),
    notaFiscal: formData.get("notaFiscal"),
    observacao: formData.get("observacao"),
    idades: formData.getAll("idades"),
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  // Obra e concessão vêm do contexto da obra ativa no servidor, nunca do formulário.
  const { obraId, projetoId } = await getActiveObraContext();
  if (!projetoId) return { ok: false, error: "Selecione uma obra com concessão para cadastrar a moldagem." };
  if (!(await podeEscreverConcessao(projetoId))) return { ok: false, error: SO_CONSULTA };

  const r = await criarMoldagem({ projetoId, obraId, ...parsed.data });
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(ROTA);
  return { ok: true, id: r.id, codigo: r.codigo };
}

/**
 * Liga o cilindro a uma posição da ficha de rompimento. A permissão vale pela obra DA FICHA (o laboratório liga na ficha que
 * pode preencher); o banco confere de novo tipo, obra, estado e moldagem da ficha.
 */
export async function ligarCilindroAction(_prev: LigacaoActionState, formData: FormData): Promise<NonNullable<LigacaoActionState>> {
  await requireUser();
  const parsed = LIGACAO_SCHEMA.safeParse({
    cilindroId: formData.get("cilindroId"),
    fichaId: formData.get("fichaId"),
    posicao: formData.get("posicao"),
  });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const obraDaFichaId = await obraDaFicha(parsed.data.fichaId);
  if (!obraDaFichaId || !(await podePreencherFicha(obraDaFichaId))) return { ok: false, error: SEM_PERMISSAO_FICHA };

  const r = await ligarCilindro(parsed.data.cilindroId, parsed.data.fichaId, parsed.data.posicao);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(ROTA);
  return { ok: true };
}

/** Solta o cilindro da ficha em que está. A permissão vale pela obra da ficha atual do cilindro. */
export async function soltarCilindroAction(_prev: LigacaoActionState, formData: FormData): Promise<NonNullable<LigacaoActionState>> {
  await requireUser();
  const parsed = SOLTAR_SCHEMA.safeParse({ cilindroId: formData.get("cilindroId") });
  if (!parsed.success) return { ok: false, error: "Verifique os campos.", fieldErrors: fieldErrorsOf(parsed.error) };

  const atual = await fichaDoCilindro(parsed.data.cilindroId);
  if (!atual.ok) return { ok: false, error: atual.error };
  if (!atual.fichaId) return { ok: false, error: "Este cilindro não está ligado a nenhuma ficha." };

  const obraDaFichaId = await obraDaFicha(atual.fichaId);
  if (!obraDaFichaId || !(await podePreencherFicha(obraDaFichaId))) return { ok: false, error: SEM_PERMISSAO_FICHA };

  const r = await soltarCilindro(parsed.data.cilindroId);
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath(ROTA);
  return { ok: true };
}
