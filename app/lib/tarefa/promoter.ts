import "server-only";

import { requireUser, requireActiveObra } from "@/lib/auth";
import type { PendenciaRow } from "@/lib/pendencia/schema";
import { isTarefaOrigemTipo, type TarefaOrigemTipo } from "@/lib/domain/tarefa";
import { createTarefa } from "./queries";
import { TAREFA_FORM_SCHEMA } from "./schema";

/**
 * Promoter de pendências (T-63) — materializa uma pendência COMPUTADA
 * (lib/pendencia, T-24) como TAREFA persistida no kanban.
 *
 * Histórico: o plano T-63 citava "reusar promotePendencia (T-24.B)" —
 * verificação em 2026-08-16 mostrou que T-24.B entregou as pendências
 * computadas (computeAmarracoes), não um promoter. Este módulo É o
 * promoter (Handoff §Sessão (5)).
 *
 * Idempotência: unique parcial (tenant, obra, origem_tipo, origem_id) da
 * migration 0024 — re-delegar a mesma pendência reusa a tarefa e apenas
 * re-sincroniza atribuições (upsert na PK composta reativa removidas).
 *
 * ONLINE-ONLY (decisão da fatia): não entra na fila offline do T-60.
 */

/** Converte origem de pendência → origem de tarefa (1:1; manual não existe em pendência). */
function origemTarefaDe(p: PendenciaRow): { tipo: TarefaOrigemTipo; id: string } | null {
  if (!isTarefaOrigemTipo(p.origem_tipo)) return null;
  return { tipo: p.origem_tipo, id: p.id };
}

/**
 * Delega uma pendência: cria (ou reusa) a tarefa de origem correspondente
 * atribuída ao(s) responsável(is) escolhido(s) no form.
 *
 * O form `/minhas-tarefas/nova` recebe a pendência via query params e
 * chama esta action no submit — o aceite da fatia ("tarefa delegada a
 * partir de uma pendência aparece no kanban do responsável") é o teste
 * de ponta a ponta deste fluxo.
 */
export async function delegarPendencia(args: {
  pendencia: {
    id: string;
    origem_tipo: string;
    titulo: string;
    motivo: string;
    href: string;
  };
  responsaveis: string[];
  apoios?: string[];
  prioridade?: "baixa" | "media" | "alta" | "urgente";
  dataFimPlanejada?: string;
}): Promise<
  | { ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }
> {
  const { pendencia, responsaveis, apoios = [], prioridade = "media", dataFimPlanejada } = args;

  const user = await requireUser();
  const obraId = await requireActiveObra();

  const origem = origemTarefaDe(pendencia as PendenciaRow);
  if (!origem) {
    return { ok: false, error: `Origem de pendência desconhecida: ${pendencia.origem_tipo}.` };
  }

  const parsed = TAREFA_FORM_SCHEMA.safeParse({
    titulo: pendencia.titulo,
    descricao: pendencia.motivo,
    prioridade,
    data_inicio_planejada: "",
    data_fim_planejada: dataFimPlanejada ?? "",
    responsaveis,
    apoios,
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      fieldErrors[issue.path.join(".")] = issue.message;
    }
    return { ok: false, error: "Dados inválidos para delegar.", fieldErrors };
  }

  return createTarefa({
    obraId,
    values: parsed.data,
    origem: {
      tipo: origem.tipo,
      id: origem.id,
      href: pendencia.href,
      tituloSugerido: pendencia.titulo,
    },
    criadoPor: user.id,
  });
}
