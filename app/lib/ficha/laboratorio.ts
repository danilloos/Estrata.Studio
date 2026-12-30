import { cache } from "react";
import { createServerClient } from "@/lib/supabase-server";
import { logger } from "@/lib/logger";
import { mensagemErroBanco } from "@/lib/db/erro";
import { resolveTenantId } from "@/lib/tenant";

/**
 * Laboratório nas telas de ficha (migration 0227). O laboratório não lê as tabelas `obra`, `equipamento` nem
 * `lote_usinagem`: lê só as três visões mínimas (`vw_laboratorio_*`), filtradas no banco pela concessão dele.
 * Tudo aqui lê dessas visões (e do vínculo `ficha_equipamento`, que o banco abre só nas fichas dele). Erro de
 * leitura devolve lista vazia, nunca amplia o que o laboratório vê.
 */

export interface ObraLaboratorio {
  id: string;
  nome: string;
}

export interface EquipamentoLaboratorio {
  id: string;
  codigo: string;
  descricao: string;
  ativo: boolean;
}

export interface LoteLaboratorio {
  id: string;
  rotulo: string;
}

/** Obras da concessão do laboratório (só id e nome), em ordem alfabética. */
export async function listObrasLaboratorio(): Promise<ObraLaboratorio[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("vw_laboratorio_obra").select("id, nome").order("nome", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[ficha.listObrasLaboratorio]");
    return [];
  }
  return (data ?? []).map((o) => ({ id: o.id as string, nome: o.nome as string }));
}

/**
 * Equipamentos do cliente (identificação). A tela de escolha oferece só os ativos; o banco recusa os inativos.
 * Uma leitura por pedido (`cache()` do React, nunca entre pedidos): a página da ficha usa a lista inteira e a dos ligados.
 */
export const listEquipamentosLaboratorio = cache(async (): Promise<EquipamentoLaboratorio[]> => {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("vw_laboratorio_equipamento")
    .select("id, codigo, descricao, ativo")
    .order("codigo", { ascending: true });
  if (error) {
    logger.warn({ err: error }, "[ficha.listEquipamentosLaboratorio]");
    return [];
  }
  return (data ?? []).map((e) => ({
    id: e.id as string,
    codigo: e.codigo as string,
    descricao: e.descricao as string,
    ativo: Boolean(e.ativo),
  }));
});

/** Equipamentos já ligados à ficha: vínculo (RLS: só das fichas dele) cruzado com a visão de equipamentos. */
export async function listEquipamentosDaFichaLaboratorio(fichaId: string): Promise<EquipamentoLaboratorio[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("ficha_equipamento").select("equipamento_id").eq("ficha_id", fichaId);
  if (error) {
    logger.warn({ err: error }, "[ficha.listEquipamentosDaFichaLaboratorio]");
    return [];
  }
  const ids = new Set((data ?? []).map((v) => v.equipamento_id as string));
  if (ids.size === 0) return [];
  return (await listEquipamentosLaboratorio()).filter((e) => ids.has(e.id));
}

/** Lotes da obra para o seletor "Lote" (mais recentes primeiro), com o lote atual da ficha sempre presente. */
export async function listLotesLaboratorio(obraId: string, loteAtualId?: string | null): Promise<LoteLaboratorio[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("vw_laboratorio_lote")
    .select("id, ticket, data_usinagem")
    .eq("obra_id", obraId)
    .order("data_usinagem", { ascending: false })
    .limit(200);
  if (error) {
    logger.warn({ err: error }, "[ficha.listLotesLaboratorio]");
    return [];
  }
  const rotulo = (l: { ticket: unknown; data_usinagem: unknown }) => {
    const [a, m, d] = String(l.data_usinagem).split("-");
    return `${l.ticket as string} (${d}/${m}/${a})`;
  };
  const lotes = (data ?? []).map((l) => ({ id: l.id as string, rotulo: rotulo(l) }));
  if (loteAtualId && !lotes.some((l) => l.id === loteAtualId)) {
    const { data: atual } = await supabase
      .from("vw_laboratorio_lote")
      .select("id, ticket, data_usinagem")
      .eq("id", loteAtualId)
      .eq("obra_id", obraId)
      .maybeSingle();
    if (atual) lotes.push({ id: atual.id as string, rotulo: rotulo(atual) });
  }
  return lotes;
}

const MSG_ERRO_VINCULO = {
  rls: "Você não pode mudar os equipamentos desta ficha (só nas da sua concessão, antes de validar).",
  duplicado: "Este equipamento já está ligado à ficha.",
  padrao: "Não foi possível mudar os equipamentos da ficha. Tente de novo.",
};

/** Liga o equipamento à ficha. O banco confere ficha da obra dele em preenchimento e equipamento ativo da visão. */
export async function ligarEquipamentoFicha(fichaId: string, equipamentoId: string): Promise<{ error?: string }> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const tenantId = user ? await resolveTenantId(supabase, user.id) : null;
  if (!tenantId) return { error: "Não foi possível confirmar sua sessão. Atualize a página e entre de novo." };
  const { error } = await supabase
    .from("ficha_equipamento")
    .insert({ tenant_id: tenantId, ficha_id: fichaId, equipamento_id: equipamentoId });
  if (error) {
    logger.warn({ err: error }, "[ficha.ligarEquipamentoFicha]");
    return { error: mensagemErroBanco(error, MSG_ERRO_VINCULO) };
  }
  return {};
}

/** Solta o equipamento da ficha (só nas fichas dele em preenchimento; o banco recusa as demais). */
export async function soltarEquipamentoFicha(fichaId: string, equipamentoId: string): Promise<{ error?: string }> {
  const supabase = await createServerClient();
  const { error } = await supabase.from("ficha_equipamento").delete().eq("ficha_id", fichaId).eq("equipamento_id", equipamentoId);
  if (error) {
    logger.warn({ err: error }, "[ficha.soltarEquipamentoFicha]");
    return { error: mensagemErroBanco(error, MSG_ERRO_VINCULO) };
  }
  return {};
}
