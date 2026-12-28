import { z } from "@/lib/zod";

/**
 * Schema de Tarefa (T-63) — tipos de linha + validação de forms.
 *
 * Linhas espelham as colunas da migration 0024 (tarefa/tarefa_atribuicao
 * e views vw_minhas_tarefas/vw_tarefas_obra). Domínio (transições, labels)
 * vive em `lib/domain/tarefa.ts`.
 */

/**
 * `origem_href` vira o link "Ver origem": só vale caminho interno do app
 * (T-214 A-01). Uma barra inicial única, sem esquema, sem barra invertida e
 * sem caractere de controle ou espaço; qualquer outra coisa vira `null`.
 */
export function caminhoInternoOuNull(href: unknown): string | null {
  if (typeof href !== "string") return null;
  if (!href.startsWith("/") || href.startsWith("//")) return null;
  if (/[\\\s\u0000-\u001f\u007f]/.test(href)) return null;
  return href;
}

export const TAREFA_FORM_SCHEMA = z.object({
  titulo: z
    .string()
    .trim()
    .min(3, "Título deve ter ao menos 3 caracteres.")
    .max(200, "Título deve ter no máximo 200 caracteres."),
  descricao: z
    .string()
    .trim()
    .max(2000, "Descrição deve ter no máximo 2000 caracteres.")
    .optional()
    .or(z.literal("")),
  prioridade: z.enum(["baixa", "media", "alta", "urgente"]),
  /** Rework 0043 — datas planejadas (YYYY-MM-DD input date) ou vazio. */
  data_inicio_planejada: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use AAAA-MM-DD).")
    .or(z.literal(""))
    .optional(),
  data_fim_planejada: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida (use AAAA-MM-DD).")
    .or(z.literal(""))
    .optional(),
  /** user_ids dos responsáveis (min 1 — kanban do responsável depende disso). */
  responsaveis: z
    .array(z.string().guid())
    .min(1, "Pelo menos 1 responsável é obrigatório."),
  apoios: z.array(z.string().guid()).default([]),
}).refine(
  (v) =>
    !v.data_inicio_planejada ||
    !v.data_fim_planejada ||
    v.data_fim_planejada >= v.data_inicio_planejada,
  {
    message: "Término planejado não pode ser anterior ao início.",
    path: ["data_fim_planejada"],
  }
);

export type TarefaFormValues = z.infer<typeof TAREFA_FORM_SCHEMA>;

/** Linha da vw_minhas_tarefas (kanban escopo Pessoal). */
export interface TarefaMinhaRow {
  id: string;
  tenant_id: string;
  obra_id: string;
  titulo: string;
  descricao: string | null;
  status: string;
  prioridade: string;
  origem_tipo: string;
  origem_id: string | null;
  origem_href: string | null;
  data_inicio_planejada: string | null;
  data_fim_planejada: string | null;
  data_conclusao: string | null;
  concluida_por: string | null;
  criado_por: string | null;
  criado_em: string;
  atualizado_em: string;
  meu_papel: string;
  /** Ordem do card dentro da coluna (T-172, mig 0087). */
  posicao: number;
  /** NC-AAAA-0001 (só tarefa de origem `nc`; mig 0114). */
  numero?: string | null;
  /** Etapa da NC (T-218 f1, mig 0115); null fora de NC. */
  etapa_nc?: string | null;
}

/** Linha da vw_tarefas_obra (kanban escopo Obra — gestores/criadores). */
export interface TarefaObraRow extends TarefaMinhaRow {
  qtd_responsaveis: number;
  qtd_apoios: number;
}

/** Atribuição com nome do user (detalhe + chips). */
export interface TarefaAtribuicaoRow {
  user_id: string;
  nome: string;
  email: string;
  papel: string;
  atribuido_por: string | null;
  criado_em: string;
  removido_em: string | null;
}

/** Evento da timeline (tabela auditoria, entidade tarefa). */
export interface TarefaTimelineEvent {
  ts: string;
  user_id: string | null;
  /** Nome do autor (join com app_user, só se a RLS deixar ler). */
  autor_nome?: string | null;
  acao: string;
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
}

/** Sub-tarefa do checklist (rework 0043). */
export interface TarefaSubtarefaRow {
  id: string;
  tarefa_id: string;
  ordem: number;
  titulo: string;
  concluida: boolean;
  concluida_por: string | null;
  concluida_em: string | null;
  criado_por: string | null;
}

/** Post do chat da tarefa (rework 0043 — imutável, soft-delete). */
export interface TarefaComentarioRow {
  id: string;
  tarefa_id: string;
  autor: string;
  autor_nome: string | null;
  autor_email: string | null;
  conteudo: string;
  criado_em: string;
}

/** Detalhe completo p/ o modal da tarefa (rework 0043). */
/** Anexo do card (T-172 f2); `pode_excluir` vem do servidor (autor, gestor ou admin). */
export interface TarefaAnexoRow {
  id: string;
  nome_arquivo: string | null;
  mime: string | null;
  tamanho_bytes: number | null;
  criado_em: string;
  url: string;
  pode_excluir: boolean;
}

export interface TarefaDetalhe {
  tarefa: TarefaMinhaRow | null;
  atribuicoes: TarefaAtribuicaoRow[];
  subtarefas: TarefaSubtarefaRow[];
  comentarios: TarefaComentarioRow[];
  timeline: TarefaTimelineEvent[];
  /** Carregado à parte pelo modal (T-172 f2). */
  anexos?: TarefaAnexoRow[];
}

/** Retorno das actions de tarefa. */
export type TarefaActionState =
  | { ok: true; id: string }
  | { ok: false; error?: string; fieldErrors?: Record<string, string> }
  | null;

/** Membro da obra p/ typeahead de responsáveis (projeto_membership join app_user). */
export interface MembroObraOption {
  user_id: string;
  nome: string;
  email: string;
  role: string;
  /** false = não vê relatórios na obra (fiscal da usina, apontador): não pode receber NC. Ausente = sem restrição. */
  ve_relatorios?: boolean;
}

/** Filtros do kanban (searchParams). */
export type TarefaEscopo = "pessoal" | "obra";

export interface TarefaFiltros {
  escopo: TarefaEscopo;
  origem: string; // "todas" | TarefaOrigemTipo
  responsavel: string; // "todos" | user_id
  periodo: "todos" | "atrasadas" | "semana";
}
