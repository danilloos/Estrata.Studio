import "server-only";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { resolveTenantId } from "@/lib/tenant";
import { isFichaStatusTerminal } from "@/lib/ficha/status";
import type { TarefaFormValues } from "../schema";
import { createTarefa } from "../queries";

/**
 * Card automático de saída de lote — funil control-usina (2026-08-24).
 * Extraído do núcleo na fatia 2 do T-53.
 *
 * Chamado por `lib/lote/queries.ts` quando um lote é liberado.
 */

// ----------------------------------------------------------------------------
// Card automático de saída de lote (funil control-usina, 2026-08-24)
// ----------------------------------------------------------------------------

/**
 * Cria o card de tarefa da saída de lote + correlaciona com as fichas já
 * criadas (`tarefa_ficha`). Chamada por `lib/lote/queries.ts` quando um
 * lote é liberado — monta `TarefaFormValues` direto em código (bypassa
 * `TAREFA_FORM_SCHEMA`, que exige ≥1 responsável: sem técnico cadastrado
 * na usina, o card nasce sem responsável e o gestor atribui depois, mesmo
 * espírito da NC automática).
 *
 * Reusa a idempotência já existente de `createTarefa` (índice único por
 * origem `tenant+obra+origem_tipo+origem_id`) — liberar o mesmo lote de
 * novo não duplica o card, só resincroniza atribuição.
 */
export async function criarCardSaidaLote(args: {
  obraId: string;
  loteId: string;
  titulo: string;
  descricao: string;
  responsavelId: string | null;
  fichaIds: readonly string[];
  criadoPor: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const { obraId, loteId, titulo, descricao, responsavelId, fichaIds, criadoPor } = args;
  const supabase = await createServerClient();
  const tenantId = await resolveTenantId(supabase, criadoPor);
  if (!tenantId) {
    return { ok: false, error: "Não foi possível confirmar o tenant para abrir o card." };
  }

  const values: TarefaFormValues = {
    titulo,
    descricao,
    prioridade: "media",
    data_inicio_planejada: "",
    data_fim_planejada: "",
    responsaveis: responsavelId ? [responsavelId] : [],
    apoios: [],
  };

  const criada = await createTarefa({
    obraId,
    values,
    origem: { tipo: "lote", id: loteId, href: `/lotes/${loteId}` },
    criadoPor,
  });
  if (!criada.ok) return criada;

  if (fichaIds.length > 0) {
    const { error: linkErr } = await supabase.from("tarefa_ficha").insert(
      fichaIds.map((fichaId) => ({ tenant_id: tenantId, tarefa_id: criada.id, ficha_id: fichaId }))
    );
    if (linkErr) {
      logger.warn({ err: linkErr, tarefaId: criada.id }, "[tarefa.criarCardSaidaLote] link tarefa_ficha");
    }
  }

  return { ok: true, id: criada.id };
}

/**
 * Fecha o card automaticamente quando TODAS as fichas correlacionadas a ele
 * chegam a status terminal (validado/reprovado/repetido/descartado) — a
 * ficha que acabou de transitar é o gatilho. Best-effort: chamada pelo
 * caller (`lib/ficha/queries.ts:updateFichaStatus`) depois que a transição
 * da FICHA já foi persistida; falha aqui não desfaz nada, só loga.
 *
 * Fecha via UPDATE direto (bypassa `podeTransicionar` da state machine
 * manual do kanban) — é um fechamento de SISTEMA, não um drag-and-drop do
 * usuário; mesma decisão de `criarCardSaidaLote` bypassando o form schema.
 */
export async function fecharCardSeFichasCompletas(fichaId: string): Promise<void> {
  const supabase = await createServerClient();

  const { data: vinculos, error: vinculoErr } = await supabase
    .from("tarefa_ficha")
    .select("tarefa_id")
    .eq("ficha_id", fichaId);
  if (vinculoErr) {
    logger.warn({ err: vinculoErr, fichaId }, "[tarefa.fecharCardSeFichasCompletas] busca vinculo");
    return;
  }
  const tarefaIds = Array.from(new Set((vinculos ?? []).map((v) => v.tarefa_id as string)));
  if (tarefaIds.length === 0) return;

  for (const tarefaId of tarefaIds) {
    const { data: irmas, error: irmasErr } = await supabase
      .from("tarefa_ficha")
      .select("ficha_id, ficha_en_saio(status)")
      .eq("tarefa_id", tarefaId);
    if (irmasErr || !irmas) {
      logger.warn({ err: irmasErr, tarefaId }, "[tarefa.fecharCardSeFichasCompletas] busca irmas");
      continue;
    }
    const todasTerminais = irmas.every((row) => {
      const ficha = row.ficha_en_saio as unknown as { status: string } | { status: string }[] | null;
      const status = Array.isArray(ficha) ? ficha[0]?.status : ficha?.status;
      return status ? isFichaStatusTerminal(status) : false;
    });
    if (!todasTerminais) continue;

    // Fecha de aberta OU em_andamento — nunca reabre/refecha cancelada.
    const { error: closeErr } = await supabase
      .from("tarefa")
      .update({ status: "concluida" })
      .eq("id", tarefaId)
      .in("status", ["aberta", "em_andamento"]);
    if (closeErr) {
      logger.warn({ err: closeErr, tarefaId }, "[tarefa.fecharCardSeFichasCompletas] update");
    }
  }
}
