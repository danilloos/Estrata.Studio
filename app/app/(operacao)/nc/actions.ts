"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import {
  podeContestarNc,
  podeEscrever,
  podeGerirNc,
  podeMoverNc,
  podeVerRelatorios,
  requireActiveObra,
  requireUser,
  SO_CONSULTA,
} from "@/lib/auth";
import {
  abrirNcManual,
  contestarNc,
  decidirCancelamentoNc,
  getNc,
  linhaDoTempoNc,
  listContestacoesNc,
  listOcorrenciasNc,
  listPedidosCancelamentoNc,
  listRepeticoesNc,
  moverEtapaNc,
  origemFichaDaNc,
  pedirCancelamentoNc,
  responderContestacaoNc,
  retirarCancelamentoNc,
  salvarCamposNc,
  transferirResponsavelNc,
  type NcCamposPatch,
  type NcCard,
} from "@/lib/tarefa/nc/queries";
import {
  DISPOSICOES_NC,
  ETAPAS_NC,
  FRASE_LIMITE_PEDIDO_NC,
  LIMITE_TEXTO_PEDIDO_NC,
  ORIGENS_NC_MANUAIS,
  validarMovimentoNc,
  validarPedidoCancelamentoNc,
  type PedidoCancelamentoEntrada,
  type DadosNc,
  type EtapaNc,
} from "@/lib/tarefa/nc/status";
import { SEM_PERMISSAO_CONTESTACAO_NC, type LinhaDoTempoResultado } from "@/lib/tarefa/nc/contestacao";
import { PREFIXO_OCORRENCIA_LOCALIZACAO, type OcorrenciasResultado } from "@/lib/tarefa/nc/ocorrencias";
import { listAnexosTarefa } from "@/lib/tarefa/anexo/queries";
import { getTarefaById, listMembrosObra } from "@/lib/tarefa/queries";
import type { MembroObraOption, TarefaAnexoRow, TarefaComentarioRow } from "@/lib/tarefa/schema";
import { hojeLocal } from "@/lib/domain/format";
import { createFicha, getFichaById } from "@/lib/ficha/queries";
import { fraseEncerrarComRepeticao, montarRepeticao, repeticaoEmAberto, repeticaoViva } from "@/lib/ficha/repeticao";

/**
 * Server Actions do quadro de NC (T-218 f1). Mesmo contrato de
 * `minhas-tarefas/actions.ts`: online-only, estado discriminado. As travas de
 * etapa rodam aqui (mensagem boa) e de novo no trigger da migration 0115.
 */

export type NcActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

const SEM_PERMISSAO_MOVER = "Só o responsável, o gestor da obra ou o administrador movem esta NC.";
const SEM_PERMISSAO_GERIR = "Só o gestor da obra ou o administrador encerram ou cancelam uma NC.";

const texto = (max: number) => z.string().trim().max(max);

const ABRIR_SCHEMA = z.object({
  titulo: z.string().trim().min(3, "Título deve ter ao menos 3 caracteres.").max(200, "Título deve ter no máximo 200 caracteres."),
  descricao: z.string().trim().max(2000, "Descrição deve ter no máximo 2000 caracteres."),
  prioridade: z.enum(["baixa", "media", "alta", "urgente"]),
  prazo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use AAAA-MM-DD).").or(z.literal("")),
  origem_nc: z.enum(ORIGENS_NC_MANUAIS as unknown as [string, ...string[]]),
  referencia: texto(200),
});

/** Abre NC manual na obra corrente (D24/D25). */
export async function abrirNcAction(_prev: NcActionState, formData: FormData): Promise<NcActionState> {
  const user = await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever(obraId))) return { ok: false, error: SO_CONSULTA };

  const parsed = ABRIR_SCHEMA.safeParse({
    titulo: String(formData.get("titulo") ?? ""),
    descricao: String(formData.get("descricao") ?? ""),
    prioridade: String(formData.get("prioridade") ?? "alta"),
    prazo: String(formData.get("prazo") ?? ""),
    origem_nc: String(formData.get("origem_nc") ?? ""),
    referencia: String(formData.get("referencia") ?? ""),
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  const r = await abrirNcManual({
    obraId,
    criadoPor: user.id,
    ...parsed.data,
    origem_nc: parsed.data.origem_nc as (typeof ORIGENS_NC_MANUAIS)[number],
  });
  if (r.ok) revalidatePath("/nc");
  return r;
}

const CAMPOS_SCHEMA = z.object({
  disposicao: z.enum(DISPOSICOES_NC).nullable().optional(),
  disposicao_justificativa: texto(2000).nullable().optional(),
  causa_raiz: texto(4000).nullable().optional(),
  acao_corretiva: texto(4000).nullable().optional(),
  evidencia_eficacia: texto(4000).nullable().optional(),
  motivo_cancelamento: texto(2000).nullable().optional(),
  /** 0230: motivo escrito para voltar a NC de etapa. */
  motivo_retorno: texto(2000).nullable().optional(),
});

const MOVER_SCHEMA = z.object({
  tarefaId: z.string().guid(),
  de: z.enum(ETAPAS_NC),
  para: z.enum(ETAPAS_NC),
  campos: CAMPOS_SCHEMA.optional(),
});

/** Texto vazio vira null; chave ausente fica de fora do patch. */
function limparCampos(c: z.infer<typeof CAMPOS_SCHEMA> | undefined): NcCamposPatch {
  const patch: NcCamposPatch = {};
  if (!c) return patch;
  for (const [k, v] of Object.entries(c)) {
    if (v === undefined) continue;
    (patch as Record<string, unknown>)[k] = typeof v === "string" && v.trim() === "" ? null : v;
  }
  return patch;
}

/**
 * Muda a NC de etapa, gravando antes os campos que a etapa exige (D31: o
 * painel abre no campo que falta e devolve tudo junto). Encerrar e cancelar
 * exigem gestor/admin; avançar, voltar e preencher exigem `podeMoverNc`.
 */
export async function moverNcAction(
  tarefaId: string,
  de: string,
  para: string,
  campos?: unknown
): Promise<NcActionState> {
  await requireUser();
  const parsed = MOVER_SCHEMA.safeParse({ tarefaId, de, para, campos });
  if (!parsed.success) return { ok: false, error: "Movimento inválido." };
  const entrada = parsed.data;

  const nc = await getNc(entrada.tarefaId);
  if (!nc) return { ok: false, error: "NC não encontrada ou sem acesso." };
  if (!(await podeEscrever(nc.obra_id))) return { ok: false, error: SO_CONSULTA };
  if (!(await podeMoverNc(nc.id))) return { ok: false, error: SEM_PERMISSAO_MOVER };
  if ((entrada.para === "encerrada" || entrada.para === "cancelada") && !(await podeGerirNc(nc.obra_id))) {
    return { ok: false, error: SEM_PERMISSAO_GERIR };
  }
  if (nc.etapa_nc !== entrada.de) {
    return { ok: false, error: "A NC mudou de etapa. Recarregue o quadro." };
  }

  const patch = limparCampos(entrada.campos);
  const dados: DadosNc = {
    disposicao: nc.disposicao,
    disposicao_justificativa: nc.disposicao_justificativa,
    causa_raiz: nc.causa_raiz,
    acao_corretiva: nc.acao_corretiva,
    evidencia_eficacia: nc.evidencia_eficacia,
    motivo_cancelamento: nc.motivo_cancelamento,
    migrada: nc.migrada,
    ...patch,
  };
  // 0230: cancelar não é movimento (pedido + segunda pessoa); o motivo de voltar vem só do que a pessoa escreveu agora.
  if (!("motivo_retorno" in patch)) dados.motivo_retorno = null;
  const validacao = validarMovimentoNc(entrada.de as EtapaNc, entrada.para as EtapaNc, dados);
  if (!validacao.ok) {
    return { ok: false, error: validacao.error, fieldErrors: { [validacao.campo]: validacao.error } };
  }

  if (entrada.para === "encerrada") {
    const aberta = repeticaoEmAberto((await listRepeticoesNc([nc.id])).get(nc.id) ?? []);
    if (aberta) return { ok: false, error: fraseEncerrarComRepeticao(aberta) };
  }

  const gravou = await salvarCamposNc(nc.id, patch);
  if (!gravou.ok) return gravou;
  const r = await moverEtapaNc({ tarefaId: nc.id, de: entrada.de as EtapaNc, para: entrada.para as EtapaNc });
  if (r.ok) {
    revalidatePath("/nc");
    revalidatePath("/minhas-tarefas");
  }
  return r;
}

const SEM_PERMISSAO_PEDIR = "Só o gestor da obra ou o administrador pedem o cancelamento de uma NC.";
const NC_TERMINAL = "NC encerrada ou cancelada não muda mais.";
const PEDIDO_NAO_ACHADO = "Este pedido de cancelamento não está mais esperando conferência. Recarregue o quadro.";
const PEDIDO_SCHEMA = z.object({
  categoria: z.string(),
  motivo: z.string().max(LIMITE_TEXTO_PEDIDO_NC, FRASE_LIMITE_PEDIDO_NC),
  evidencia: z.string().max(LIMITE_TEXTO_PEDIDO_NC, FRASE_LIMITE_PEDIDO_NC),
  duplicadaId: z.string(),
});
const GUID = z.string().guid();

/** Lê a NC e confere as travas comuns dos quatro comandos (gestor ou admin com escrita; NC ainda viva). */
async function ncParaGerir(
  tarefaId: unknown,
  mensagemSemPermissao: string
): Promise<{ nc: NcCard } | { erro: { ok: false; error: string } }> {
  const id = GUID.safeParse(tarefaId);
  if (!id.success) return { erro: { ok: false, error: "Dados inválidos." } };
  const nc = await getNc(id.data);
  if (!nc) return { erro: { ok: false, error: "NC não encontrada ou sem acesso." } };
  if (!(await podeEscrever(nc.obra_id))) return { erro: { ok: false, error: SO_CONSULTA } };
  if (!(await podeGerirNc(nc.obra_id))) return { erro: { ok: false, error: mensagemSemPermissao } };
  if (nc.etapa_nc === "encerrada" || nc.etapa_nc === "cancelada") return { erro: { ok: false, error: NC_TERMINAL } };
  return { nc };
}

/**
 * Pede o cancelamento da NC (0230). A NC não sai da etapa: outra pessoa (gestor da obra ou administrador,
 * nunca quem pediu) confere e confirma ou recusa. O banco repete todas as travas.
 */
export async function pedirCancelamentoNcAction(tarefaId: string, entrada: PedidoCancelamentoEntrada): Promise<NcActionState> {
  const user = await requireUser();
  const pedido = PEDIDO_SCHEMA.safeParse(entrada);
  if (!pedido.success) {
    const campo = pedido.error.issues[0]?.path[0];
    const limite = pedido.error.issues[0]?.code === "too_big" && typeof campo === "string";
    return limite
      ? { ok: false, error: FRASE_LIMITE_PEDIDO_NC, fieldErrors: { [campo]: FRASE_LIMITE_PEDIDO_NC } }
      : { ok: false, error: "Dados inválidos." };
  }
  const alvo = await ncParaGerir(tarefaId, SEM_PERMISSAO_PEDIR);
  if ("erro" in alvo) return alvo.erro;

  const v = validarPedidoCancelamentoNc(pedido.data);
  if (!v.ok) return { ok: false, error: v.error, fieldErrors: { [v.campo]: v.error } };

  const r = await pedirCancelamentoNc({ tarefaId: alvo.nc.id, ...pedido.data, solicitanteId: user.id });
  if (!r.ok) return r;
  revalidatePath("/nc");
  return { ok: true, id: alvo.nc.id };
}

/** Pedido pendente da NC com este id, ou nada (o pedido pode ter sido decidido ou retirado enquanto a tela estava aberta). */
async function pedidoPendente(tarefaId: string, pedidoId: unknown) {
  const mapa = await listPedidosCancelamentoNc([tarefaId]);
  const p = mapa.get(tarefaId)?.pendente ?? null;
  return p && p.id === pedidoId ? p : null;
}

/** Confirma ou recusa o pedido. Quem pediu não confere o próprio pedido; recusar exige dizer por quê. */
export async function decidirCancelamentoNcAction(
  tarefaId: string,
  pedidoId: string,
  aceitar: boolean,
  nota?: string
): Promise<NcActionState> {
  const user = await requireUser();
  const alvo = await ncParaGerir(tarefaId, SEM_PERMISSAO_PEDIR);
  if ("erro" in alvo) return alvo.erro;
  if (!aceitar && !nota?.trim()) {
    const error = "Explique por que recusa o pedido.";
    return { ok: false, error, fieldErrors: { nota: error } };
  }
  if (nota && nota.length > LIMITE_TEXTO_PEDIDO_NC) {
    return { ok: false, error: FRASE_LIMITE_PEDIDO_NC, fieldErrors: { nota: FRASE_LIMITE_PEDIDO_NC } };
  }
  const pedido = await pedidoPendente(alvo.nc.id, pedidoId);
  if (!pedido) return { ok: false, error: PEDIDO_NAO_ACHADO };
  if (pedido.solicitado_por === user.id) {
    return { ok: false, error: "Quem pediu o cancelamento não o confirma. Outra pessoa precisa conferir." };
  }
  const r = await decidirCancelamentoNc({ pedidoId: pedido.id, aceitar, nota, decisorId: user.id });
  if (!r.ok) return r;
  revalidatePath("/nc");
  revalidatePath("/minhas-tarefas");
  return { ok: true, id: alvo.nc.id };
}

/** Quem pediu retira o próprio pedido enquanto ele espera. */
export async function retirarCancelamentoNcAction(tarefaId: string, pedidoId: string): Promise<NcActionState> {
  const user = await requireUser();
  const alvo = await ncParaGerir(tarefaId, SEM_PERMISSAO_PEDIR);
  if ("erro" in alvo) return alvo.erro;
  const pedido = await pedidoPendente(alvo.nc.id, pedidoId);
  if (!pedido) return { ok: false, error: PEDIDO_NAO_ACHADO };
  if (pedido.solicitado_por !== user.id) return { ok: false, error: "Só quem pediu o cancelamento pode retirar o pedido." };
  const r = await retirarCancelamentoNc(pedido.id);
  if (!r.ok) return r;
  revalidatePath("/nc");
  return { ok: true, id: alvo.nc.id };
}

/** Texto obrigatório e no limite do banco; devolve o texto limpo ou o erro já ligado ao campo. */
function lerTexto(campo: string, valor: unknown, vazio: string): { texto: string } | { ok: false; error: string; fieldErrors: Record<string, string> } {
  const limpo = typeof valor === "string" ? valor.trim() : "";
  const error = limpo === "" ? vazio : limpo.length > LIMITE_TEXTO_PEDIDO_NC ? FRASE_LIMITE_PEDIDO_NC : null;
  return error ? { ok: false, error, fieldErrors: { [campo]: error } } : { texto: limpo };
}

/** Contesta a NC ou pede a reabertura (0242). Vale também em NC encerrada ou cancelada; a etapa não muda. */
export async function contestarNcAction(tarefaId: string, texto: string): Promise<NcActionState> {
  const user = await requireUser();
  const id = GUID.safeParse(tarefaId);
  if (!id.success) return { ok: false, error: "Dados inválidos." };
  const nc = await getNc(id.data);
  if (!nc) return { ok: false, error: "NC não encontrada ou sem acesso." };
  if (!(await podeContestarNc(nc.obra_id))) return { ok: false, error: SEM_PERMISSAO_CONTESTACAO_NC.contestar };
  const lido = lerTexto("texto", texto, "Escreva o motivo.");
  if ("ok" in lido) return lido;
  const r = await contestarNc({ tarefaId: nc.id, texto: lido.texto, autorId: user.id });
  if (!r.ok) return r;
  revalidatePath("/nc");
  return { ok: true, id: nc.id };
}

/** Responde a contestação (gestor da obra ou administrador, nunca quem contestou). A resposta é sempre escrita. */
export async function responderContestacaoNcAction(
  tarefaId: string,
  contestacaoId: string,
  aceitar: boolean,
  resposta: string
): Promise<NcActionState> {
  const user = await requireUser();
  const id = GUID.safeParse(tarefaId);
  if (!id.success || typeof aceitar !== "boolean") return { ok: false, error: "Dados inválidos." };
  const nc = await getNc(id.data);
  if (!nc) return { ok: false, error: "NC não encontrada ou sem acesso." };
  if (!(await podeEscrever(nc.obra_id))) return { ok: false, error: SO_CONSULTA };
  if (!(await podeGerirNc(nc.obra_id))) return { ok: false, error: SEM_PERMISSAO_CONTESTACAO_NC.responder };
  const lido = lerTexto("resposta", resposta, "Escreva a resposta.");
  if ("ok" in lido) return lido;
  const pedido = (await listContestacoesNc([nc.id])).get(nc.id)?.find((c) => c.id === contestacaoId && c.decisao === "pendente");
  if (!pedido) return { ok: false, error: "Este pedido não está mais esperando resposta. Recarregue o quadro." };
  if (pedido.feito_por === user.id) return { ok: false, error: "Quem contestou não responde. Outra pessoa precisa responder." };
  const r = await responderContestacaoNc({ contestacaoId: pedido.id, aceitar, resposta: lido.texto, quemId: user.id });
  if (!r.ok) return r;
  revalidatePath("/nc");
  revalidatePath("/minhas-tarefas");
  return { ok: true, id: nc.id };
}

/** Passa a NC para outra pessoa da obra (gestor ou administrador). O prazo e o resto da NC não mudam. */
export async function transferirResponsavelNcAction(tarefaId: string, novoUserId: string): Promise<NcActionState> {
  const user = await requireUser();
  const novo = GUID.safeParse(novoUserId);
  if (!novo.success) return { ok: false, error: "Escolha a pessoa que assume a NC." };
  const alvo = await ncParaGerir(tarefaId, "Só o gestor da obra ou o administrador passam a NC para outra pessoa.");
  if ("erro" in alvo) return alvo.erro;
  const r = await transferirResponsavelNc({ tarefaId: alvo.nc.id, novoUserId: novo.data, porUserId: user.id });
  if (!r.ok) return r;
  revalidatePath("/nc");
  revalidatePath("/minhas-tarefas");
  return { ok: true, id: alvo.nc.id };
}

/**
 * Abre a ficha nova que repete o ensaio da NC (0241): mesmo cabeçalho, sem medidas, ligada à NC e à ficha antiga.
 * Uma por vez. Quem abre é quem move a NC; o laboratório preenche depois.
 */
export async function repetirEnsaioNcAction(tarefaId: string): Promise<NcActionState> {
  await requireUser();
  const id = GUID.safeParse(tarefaId);
  if (!id.success) return { ok: false, error: "Dados inválidos." };
  const nc = await getNc(id.data);
  if (!nc) return { ok: false, error: "NC não encontrada ou sem acesso." };
  if (!(await podeEscrever(nc.obra_id))) return { ok: false, error: SO_CONSULTA };
  if (!(await podeMoverNc(nc.id))) return { ok: false, error: SEM_PERMISSAO_MOVER };
  if (nc.etapa_nc === "encerrada" || nc.etapa_nc === "cancelada") return { ok: false, error: NC_TERMINAL };

  const origemId = await origemFichaDaNc(nc.id);
  if (!origemId) return { ok: false, error: "Só a NC aberta por uma ficha de ensaio pode repetir o ensaio." };
  const viva = repeticaoViva((await listRepeticoesNc([nc.id])).get(nc.id) ?? []);
  if (viva) return { ok: false, error: `Esta NC já tem um ensaio repetido: ${viva.codigo ?? "ficha nova"}. Recarregue o quadro.` };
  const origem = await getFichaById(origemId, nc.obra_id);
  if (!origem) return { ok: false, error: "A ficha que abriu a NC não foi encontrada." };

  const r = await createFicha(nc.obra_id, montarRepeticao(origem, { ncId: nc.id, obraId: nc.obra_id, hoje: hojeLocal() }));
  if (!r.id) return { ok: false, error: r.error ?? "Não foi possível abrir a ficha nova." };
  revalidatePath("/nc");
  revalidatePath("/fichas");
  return { ok: true, id: r.id };
}

/** Ocorrências da NC (DECISÃO-82): só de NC que a RLS mostra a quem pede. */
export async function ocorrenciasNcAction(tarefaId: string): Promise<OcorrenciasResultado> {
  await requireUser();
  const id = z.string().guid().safeParse(tarefaId);
  if (!id.success) return { ok: true, itens: [] };
  const nc = await getNc(id.data);
  if (!nc) return { ok: true, itens: [] };
  // P-04: o painel da NC é do quadro (relatório); a RLS ainda mostra ao fiscal/apontador a NC que abriram.
  if (!(await podeVerRelatorios(nc.obra_id))) return { ok: true, itens: [] };
  return listOcorrenciasNc(nc.id);
}

/** Linha do tempo da NC, com a mesma trava das ocorrências. */
export async function linhaDoTempoNcAction(tarefaId: string): Promise<LinhaDoTempoResultado> {
  await requireUser();
  const id = GUID.safeParse(tarefaId);
  if (!id.success) return { ok: false };
  const nc = await getNc(id.data);
  if (!nc || !(await podeVerRelatorios(nc.obra_id))) return { ok: false };
  return linhaDoTempoNc(nc.id);
}

export type ConversaNcResultado =
  | { ok: true; comentarios: TarefaComentarioRow[]; anexos: TarefaAnexoRow[]; membros: MembroObraOption[] }
  | { ok: false };

/** Comentários e anexos da NC. As ocorrências gravadas pelo banco ficam de fora: já têm lista própria no painel. */
export async function conversaNcAction(tarefaId: string): Promise<ConversaNcResultado> {
  await requireUser();
  const id = z.string().guid().safeParse(tarefaId);
  if (!id.success) return { ok: false };
  const nc = await getNc(id.data);
  if (!nc || !(await podeVerRelatorios(nc.obra_id))) return { ok: false };
  const [detalhe, anexos, membros] = await Promise.all([
    getTarefaById(nc.id),
    listAnexosTarefa(nc.id, nc.obra_id),
    listMembrosObra(nc.obra_id),
  ]);
  if (!detalhe) return { ok: false };
  return {
    ok: true,
    comentarios: detalhe.comentarios.filter((c) => !c.conteudo.startsWith(PREFIXO_OCORRENCIA_LOCALIZACAO)),
    anexos,
    membros,
  };
}

/** Salva campos sem mudar de etapa (botão "Salvar" do painel). */
export async function salvarNcAction(tarefaId: string, campos: unknown): Promise<NcActionState> {
  await requireUser();
  const id = z.string().guid().safeParse(tarefaId);
  const parsed = CAMPOS_SCHEMA.safeParse(campos);
  if (!id.success || !parsed.success) return { ok: false, error: "Dados inválidos." };

  const nc = await getNc(id.data);
  if (!nc) return { ok: false, error: "NC não encontrada ou sem acesso." };
  if (!(await podeEscrever(nc.obra_id))) return { ok: false, error: SO_CONSULTA };
  if (!(await podeMoverNc(nc.id))) return { ok: false, error: SEM_PERMISSAO_MOVER };

  const r = await salvarCamposNc(nc.id, limparCampos(parsed.data));
  if (r.ok) revalidatePath("/nc");
  return r;
}
