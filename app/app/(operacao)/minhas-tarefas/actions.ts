"use server";

import { revalidatePath } from "next/cache";
import { z } from "@/lib/zod";
import { requireUser, requireActiveObra, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import {
  arquivarTarefa,
  createTarefa,
  getTarefaById,
  lerPosicoesTarefas,
  rebalancearColunaTarefa,
  reordenarTarefa,
  updateTarefa,
  updateTarefaStatus,
} from "@/lib/tarefa/queries";
import {
  createSubtarefa,
  excluirSubtarefa,
  toggleSubtarefa,
} from "@/lib/tarefa/subtarefa/queries";
import { createComentario } from "@/lib/tarefa/comentario/queries";
import {
  anexarArquivoTarefa,
  excluirAnexoTarefa,
  listAnexosTarefa,
} from "@/lib/tarefa/anexo/queries";
import { detectarMimeArquivo } from "@/lib/anexo/tipo";
import { delegarPendencia } from "@/lib/tarefa/promoter";
import { TAREFA_FORM_SCHEMA } from "@/lib/tarefa/schema";
import {
  calcularPosicao,
  isTarefaOrigemTipo,
  isTarefaPrioridade,
  KANBAN_COLUNAS,
  type TarefaStatus,
} from "@/lib/domain/tarefa";

/**
 * Server Actions do Kanban de Tarefas (T-63).
 *
 * Padrão do repo (T-61.2): SEM useActionState (React 18) — estado via
 * useState manual no FormPanel; aqui só o contrato (prev, formData) → state.
 * ONLINE-ONLY v1: sem enqueueOfflineOp (decisão da fatia — ver ADR-002).
 */

export type TarefaActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

function parseResponsaveis(formData: FormData): {
  responsaveis: string[];
  apoios: string[];
} {
  const responsaveis = formData
    .getAll("responsaveis")
    .map((v) => String(v))
    .filter(Boolean);
  const apoios = formData
    .getAll("apoios")
    .map((v) => String(v))
    .filter(Boolean);
  return { responsaveis, apoios };
}

/** Cria tarefa manual (form /minhas-tarefas/nova sem origem). */
export async function createTarefaAction(
  _prev: TarefaActionState,
  formData: FormData
): Promise<TarefaActionState> {
  const user = await requireUser();
  const obraId = await requireActiveObra();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };

  const raw = {
    titulo: String(formData.get("titulo") ?? ""),
    descricao: String(formData.get("descricao") ?? ""),
    prioridade: String(formData.get("prioridade") ?? "media"),
    data_inicio_planejada: String(formData.get("data_inicio_planejada") ?? ""),
    data_fim_planejada: String(formData.get("data_fim_planejada") ?? ""),
    ...parseResponsaveis(formData),
  };

  const parsed = TAREFA_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  // Origem via query params serializados no form (delegação de pendência)
  const origemTipo = String(formData.get("origem_tipo") ?? "manual");
  const origemId = String(formData.get("origem_id") ?? "");
  const origemHref = String(formData.get("origem_href") ?? "");
  const origemTitulo = String(formData.get("origem_titulo_sugerido") ?? "");

  const result = await createTarefa({
    obraId,
    values: parsed.data,
    origem:
      origemTipo !== "manual" &&
      origemId &&
      isTarefaOrigemTipo(origemTipo)
        ? {
            tipo: origemTipo,
            id: origemId,
            href: origemHref || undefined,
            tituloSugerido: origemTitulo || undefined,
          }
        : undefined,
    criadoPor: user.id,
  });

  if (!result.ok) return result;
  revalidatePath("/minhas-tarefas");
  revalidatePath("/pendencias");
  return result;
}

/** Delega pendência (CTA em /pendencias → form /nova com origem). */
export async function delegarPendenciaAction(
  _prev: TarefaActionState,
  formData: FormData
): Promise<TarefaActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const pendencia = {
    id: String(formData.get("origem_id") ?? ""),
    origem_tipo: String(formData.get("origem_tipo") ?? ""),
    titulo: String(formData.get("origem_titulo_sugerido") ?? ""),
    motivo: String(formData.get("descricao") ?? ""),
    href: String(formData.get("origem_href") ?? ""),
  };
  const prioridadeRaw = String(formData.get("prioridade") ?? "media");
  const { responsaveis, apoios } = parseResponsaveis(formData);

  const result = await delegarPendencia({
    pendencia,
    responsaveis,
    apoios,
    prioridade: isTarefaPrioridade(prioridadeRaw) ? prioridadeRaw : "media",
    dataFimPlanejada: String(formData.get("data_fim_planejada") ?? ""),
  });

  if (!result.ok) return result;
  revalidatePath("/minhas-tarefas");
  revalidatePath("/pendencias");
  return result;
}

const COLUNA_MUDOU = "A coluna mudou — recarregue o quadro.";

const colunaKanban = z
  .string()
  .refine((v): v is TarefaStatus => KANBAN_COLUNAS.includes(v as TarefaStatus));

const MOVER_SCHEMA = z.object({
  tarefaId: z.string().guid(),
  de: colunaKanban,
  para: colunaKanban,
  vizinhos: z
    .object({
      anteriorId: z.string().guid().nullable(),
      seguinteId: z.string().guid().nullable(),
    })
    .optional(),
});

/**
 * Drag-and-drop do kanban (T-172). Sem `vizinhos`: só troca o status e o
 * trigger põe o card no topo. Com `vizinhos`: a posição sai das posições lidas
 * pela RLS (nunca de números do cliente); mesma coluna = só `posicao`.
 */
export async function moverTarefaAction(
  tarefaId: string,
  de: string,
  para: string,
  vizinhos?: { anteriorId: string | null; seguinteId: string | null }
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const parsed = MOVER_SCHEMA.safeParse({ tarefaId, de, para, vizinhos });
  if (!parsed.success) return { ok: false, error: "Movimento inválido." };
  const entrada = parsed.data;

  if (!entrada.vizinhos) {
    if (entrada.de === entrada.para) return { ok: true, id: entrada.tarefaId };
    const result = await updateTarefaStatus({
      tarefaId: entrada.tarefaId,
      de: entrada.de,
      para: entrada.para,
    });
    if (result.ok) revalidatePath("/minhas-tarefas");
    return result;
  }

  const alvo = await posicaoEntreVizinhos(
    entrada.tarefaId,
    entrada.de,
    entrada.para,
    entrada.vizinhos
  );
  if (!alvo) {
    revalidatePath("/minhas-tarefas");
    return { ok: false, error: COLUNA_MUDOU };
  }

  const result =
    entrada.de === entrada.para
      ? await reordenarTarefa({ tarefaId: entrada.tarefaId, posicao: alvo.posicao })
      : await updateTarefaStatus({
          tarefaId: entrada.tarefaId,
          de: entrada.de,
          para: entrada.para,
          posicao: alvo.posicao,
        });
  if (!result.ok) return result;
  if (alvo.rebalancear) await rebalancearColunaTarefa(alvo.obraId, entrada.para);
  revalidatePath("/minhas-tarefas");
  return result;
}

/** null = quadro desatualizado (card/vizinho sumiu, mudou de coluna, fora de ordem ou empate entre obras). */
async function posicaoEntreVizinhos(
  tarefaId: string,
  de: TarefaStatus,
  para: TarefaStatus,
  vizinhos: { anteriorId: string | null; seguinteId: string | null }
): Promise<{ posicao: number; rebalancear: boolean; obraId: string } | null> {
  const { anteriorId, seguinteId } = vizinhos;
  const ids = [tarefaId, anteriorId, seguinteId].filter(
    (id): id is string => id !== null
  );
  const ler = async () =>
    new Map((await lerPosicoesTarefas(ids)).map((l) => [l.id, l]));
  let linhas = await ler();

  // Empate na mesma obra (insert concorrente, last-write-wins) só se desfaz renumerando a coluna.
  const ant = anteriorId === null ? undefined : linhas.get(anteriorId);
  const seg = seguinteId === null ? undefined : linhas.get(seguinteId);
  if (
    ant && seg &&
    ant.status === para && seg.status === para &&
    ant.obra_id === seg.obra_id && ant.posicao === seg.posicao
  ) {
    await rebalancearColunaTarefa(ant.obra_id, para);
    linhas = await ler();
  }

  const card = linhas.get(tarefaId);
  if (!card || card.status !== de) return null;
  const vizinho = (id: string | null) => {
    if (id === null) return { ok: true as const, posicao: null };
    const l = linhas.get(id);
    return l && l.status === para
      ? { ok: true as const, posicao: l.posicao }
      : { ok: false as const };
  };
  const anterior = vizinho(anteriorId);
  const seguinte = vizinho(seguinteId);
  if (!anterior.ok || !seguinte.ok) return null;

  try {
    const calculada = calcularPosicao(anterior.posicao, seguinte.posicao);
    // Status novo com posicao igual à antiga = "sem posicao" para o trigger da 0087 (iria ao topo).
    const alvo =
      de !== para && calculada.posicao === card.posicao
        ? calcularPosicao(anterior.posicao, calculada.posicao)
        : calculada;
    return { ...alvo, obraId: card.obra_id };
  } catch (err) {
    if (err instanceof RangeError) return null;
    throw err;
  }
}

/** Edita tarefa (form do detalhe). */
export async function updateTarefaAction(
  _prev: TarefaActionState,
  formData: FormData
): Promise<TarefaActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const tarefaId = String(formData.get("tarefa_id") ?? "");
  if (!tarefaId) return { ok: false, error: "Tarefa não identificada." };

  const raw = {
    titulo: String(formData.get("titulo") ?? ""),
    descricao: String(formData.get("descricao") ?? ""),
    prioridade: String(formData.get("prioridade") ?? "media"),
    data_inicio_planejada: String(formData.get("data_inicio_planejada") ?? ""),
    data_fim_planejada: String(formData.get("data_fim_planejada") ?? ""),
    ...parseResponsaveis(formData),
  };

  const parsed = TAREFA_FORM_SCHEMA.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".");
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Verifique os campos.", fieldErrors };
  }

  const result = await updateTarefa(tarefaId, parsed.data);
  if (!result.ok) return result;
  revalidatePath("/minhas-tarefas");
  revalidatePath(`/minhas-tarefas/${tarefaId}`);
  return result;
}

/** Arquiva (soft delete) — remove do kanban. */
export async function arquivarTarefaAction(
  tarefaId: string
): Promise<TarefaActionState> {
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const result = await arquivarTarefa(tarefaId);
  if (result.ok) revalidatePath("/minhas-tarefas");
  return result;
}

// ----------------------------------------------------------------------------
// Rework 0043 — sub-tarefas e chat
// ----------------------------------------------------------------------------

export async function criarSubtarefaAction(
  tarefaId: string,
  titulo: string
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const t = titulo.trim();
  if (t.length < 1 || t.length > 200) {
    return { ok: false, error: "Título da sub-tarefa: 1 a 200 caracteres." };
  }
  const result = await createSubtarefa({ tarefaId, titulo: t });
  if (result.ok) revalidatePath("/minhas-tarefas");
  return result;
}

export async function toggleSubtarefaAction(
  subtarefaId: string,
  concluida: boolean
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const result = await toggleSubtarefa({ subtarefaId, concluida });
  if (result.ok) revalidatePath("/minhas-tarefas");
  return result;
}

export async function excluirSubtarefaAction(
  subtarefaId: string
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const result = await excluirSubtarefa(subtarefaId);
  if (result.ok) revalidatePath("/minhas-tarefas");
  return result;
}

export async function comentarTarefaAction(
  tarefaId: string,
  conteudo: string
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const c = conteudo.trim();
  if (c.length < 1 || c.length > 2000) {
    return { ok: false, error: "Comentário: 1 a 2000 caracteres." };
  }
  const result = await createComentario({ tarefaId, conteudo: c });
  if (result.ok) revalidatePath("/minhas-tarefas");
  return result;
}

/** Rework 0043: carrega o detalhe (atribuições+subtarefas+chat) p/ o modal. */
export async function carregarDetalheTarefaAction(
  tarefaId: string
): Promise<
  | { ok: true; detalhe: import("@/lib/tarefa/schema").TarefaDetalhe }
  | { ok: false; error: string }
> {
  await requireUser();
  const detalhe = await getTarefaById(tarefaId);
  if (!detalhe?.tarefa) {
    return { ok: false, error: "Tarefa não encontrada ou sem permissão." };
  }
  const anexos = await listAnexosTarefa(tarefaId, detalhe.tarefa.obra_id);
  return { ok: true, detalhe: { ...detalhe, anexos } };
}

// ----------------------------------------------------------------------------
// T-172 f2 — anexos do card
// ----------------------------------------------------------------------------

const ANEXO_MAX_BYTES = 10 * 1024 * 1024; // = file_size_limit do bucket (mig 0088)
const UUID = z.string().guid();

export async function anexarArquivoTarefaAction(
  formData: FormData
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  const tarefaId = String(formData.get("tarefa_id") ?? "");
  const file = formData.get("arquivo");
  if (!UUID.safeParse(tarefaId).success) {
    return { ok: false, error: "Tarefa não identificada." };
  }
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, error: "Escolha um arquivo." };
  }
  if (file.size > ANEXO_MAX_BYTES) {
    return { ok: false, error: "Arquivo acima de 10 MB." };
  }
  const cabecalho = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  const mime = detectarMimeArquivo(cabecalho, file.name);
  if (!mime) {
    return {
      ok: false,
      error: "Tipo de arquivo não aceito. Envie PDF, imagem (PNG, JPEG, WEBP), DOCX ou XLSX.",
    };
  }
  const r = await anexarArquivoTarefa({ tarefaId, file, mime });
  if (!r.ok) return r;
  revalidatePath("/minhas-tarefas");
  return { ok: true, id: tarefaId };
}

export async function excluirAnexoTarefaAction(
  anexoId: string
): Promise<TarefaActionState> {
  await requireUser();
  if (!(await podeEscrever())) return { ok: false, error: SO_CONSULTA };
  if (!UUID.safeParse(anexoId).success) {
    return { ok: false, error: "Anexo não identificado." };
  }
  const r = await excluirAnexoTarefa(anexoId);
  if (!r.ok) return r;
  revalidatePath("/minhas-tarefas");
  return { ok: true, id: anexoId };
}
