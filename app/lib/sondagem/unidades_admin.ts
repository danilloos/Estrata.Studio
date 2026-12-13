import "server-only";
import { createServerClient } from "@/lib/supabase-server";
import { adminSql } from "@/lib/supabase-admin";
import { logger } from "@/lib/logger";
import { UNIDADES_PADRAO, type GrupoUnidade } from "@/lib/domain/sondagem/unidades";

/**
 * Editor do catálogo de unidades geotécnicas — SPECS §Sondagens §3.6, T-193 Task 10.
 *
 * As actions já autorizaram (admin do tenant + concessão visível pela RLS). Aqui
 * tudo vai pelo client RLS — `sondagem_unidade_write` libera o admin — exceto a
 * reordenação, que precisa de transação (ver `reordenarUnidades`).
 * O admin enxerga também as arquivadas (a policy `write` é FOR ALL e não filtra
 * `excluido_em`), por isso toda leitura de ativas filtra `excluido_em` explicitamente.
 */

export interface UnidadeAdmin {
  id: string;
  codigo: string;
  nome: string;
  ordem: number;
  grupo: GrupoUnidade;
  cor_hex: string;
  hachura: string | null;
  /** Camadas de sondagem que referenciam a unidade (bloqueia o arquivamento). */
  camadas: number;
}

export type Resultado<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export async function concessaoVisivel(projetoId: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data } = await supabase.from("projeto").select("id").eq("id", projetoId).maybeSingle();
  return Boolean(data);
}

async function contarCamadas(unidadeId: string): Promise<number | null> {
  const supabase = await createServerClient();
  const { count, error } = await supabase
    .from("sondagem_camada")
    .select("id", { count: "exact", head: true })
    .eq("unidade_id", unidadeId);
  if (error) {
    logger.warn({ err: error }, "[sondagem.unidades_admin.contarCamadas]");
    return null;
  }
  return count ?? 0;
}

export async function listarUnidadesAdmin(projetoId: string): Promise<{ unidades: UnidadeAdmin[]; erro: boolean }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("sondagem_unidade")
    .select("id, codigo, nome, ordem, grupo, cor_hex, hachura")
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    .order("ordem", { ascending: true });
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[sondagem.unidades_admin.listar]");
    return { unidades: [], erro: true };
  }
  const base = data as Omit<UnidadeAdmin, "camadas">[];
  const contagens = await Promise.all(base.map((u) => contarCamadas(u.id)));
  return {
    unidades: base.map((u, i) => ({ ...u, ordem: Number(u.ordem), camadas: contagens[i] ?? 0 })),
    erro: contagens.some((c) => c === null),
  };
}

async function proximaOrdem(projetoId: string): Promise<number | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("sondagem_unidade")
    .select("ordem")
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    .order("ordem", { ascending: false })
    .limit(1);
  if (error || !data) return null;
  return data.length ? Number((data[0] as { ordem: number }).ordem) + 1 : 1;
}

export interface DadosUnidade {
  nome: string;
  grupo: GrupoUnidade;
  cor_hex: string;
  hachura: string | null;
}

export async function criarUnidade(
  tenantId: string,
  projetoId: string,
  dados: DadosUnidade & { codigo: string }
): Promise<Resultado> {
  const ordem = await proximaOrdem(projetoId);
  if (ordem === null) return { ok: false, error: "Falha ao ler o catálogo. Tente novamente." };
  const supabase = await createServerClient();
  const { error } = await supabase
    .from("sondagem_unidade")
    .insert({ ...dados, ordem, tenant_id: tenantId, projeto_id: projetoId });
  if (error) {
    if ((error as { code?: string }).code === "23505") {
      return {
        ok: false,
        error: "Já existe uma unidade com este código nesta concessão (talvez arquivada). O código não se reutiliza.",
      };
    }
    logger.error({ err: error }, "[sondagem.unidades_admin.criar]");
    return { ok: false, error: "Falha ao criar a unidade." };
  }
  return { ok: true };
}

export async function atualizarUnidade(projetoId: string, id: string, dados: DadosUnidade): Promise<Resultado> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("sondagem_unidade")
    .update(dados)
    .eq("id", id)
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    .select("id");
  if (error) {
    logger.error({ err: error }, "[sondagem.unidades_admin.atualizar]");
    return { ok: false, error: "Falha ao salvar a unidade." };
  }
  if (!data || data.length === 0) return { ok: false, error: "Unidade não encontrada nesta concessão." };
  return { ok: true };
}

export async function arquivarUnidade(projetoId: string, id: string): Promise<Resultado> {
  const camadas = await contarCamadas(id);
  if (camadas === null) return { ok: false, error: "Falha ao conferir o uso da unidade. Tente novamente." };
  if (camadas > 0) {
    return {
      ok: false,
      error: `Há ${camadas} camada${camadas === 1 ? "" : "s"} de sondagem nesta unidade. Reclassifique-as para outra unidade (perfil longitudinal ou ficha do furo) antes de arquivar.`,
    };
  }
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("sondagem_unidade")
    .update({ excluido_em: new Date().toISOString() })
    .eq("id", id)
    .eq("projeto_id", projetoId)
    .is("excluido_em", null)
    .select("id");
  if (error) {
    logger.error({ err: error }, "[sondagem.unidades_admin.arquivar]");
    return { ok: false, error: "Falha ao arquivar a unidade." };
  }
  if (!data || data.length === 0) return { ok: false, error: "Unidade não encontrada nesta concessão." };
  return { ok: true };
}

/**
 * Acrescenta ao fim da ordem as unidades do catálogo-padrão que a concessão não
 * tem. As existentes (ativas) não são tocadas; uma padrão arquivada volta a ficar
 * ativa (o código é único mesmo arquivado, então inserir de novo falharia) e é
 * devolvida POR NOME em `reativadas`, para o admin ver que um arquivamento
 * deliberado foi desfeito. Um único insert de várias linhas e um único update
 * `where codigo in (...)`: cada tipo é atômico. Os dois tipos são duas instruções
 * (o client RLS não tem transação); o insert vai primeiro e, se o update falhar,
 * repetir a ação termina o trabalho (nada é duplicado).
 */
export async function restaurarCatalogoPadrao(
  tenantId: string,
  projetoId: string
): Promise<Resultado<{ adicionadas: number; reativadas: string[] }>> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("sondagem_unidade")
    .select("id, codigo, ordem, excluido_em")
    .eq("projeto_id", projetoId);
  if (error || !data) return { ok: false, error: "Falha ao ler o catálogo. Tente novamente." };
  const linhas = data as { id: string; codigo: string; ordem: number; excluido_em: string | null }[];
  const porCodigo = new Map(linhas.map((l) => [l.codigo, l]));
  let ordem = Math.max(0, ...linhas.filter((l) => !l.excluido_em).map((l) => Number(l.ordem)));

  const novas = [];
  const reativar: { codigo: string; nome: string }[] = [];
  for (const p of UNIDADES_PADRAO) {
    const existente = porCodigo.get(p.codigo);
    if (!existente) novas.push({ ...p, ordem: ++ordem, tenant_id: tenantId, projeto_id: projetoId });
    else if (existente.excluido_em) reativar.push({ codigo: p.codigo, nome: p.nome });
  }
  if (novas.length) {
    const r = await supabase.from("sondagem_unidade").insert(novas);
    if (r.error) {
      logger.error({ err: r.error }, "[sondagem.unidades_admin.restaurar]");
      return { ok: false, error: "Falha ao restaurar o catálogo-padrão. Nada foi alterado." };
    }
  }
  if (reativar.length) {
    const r = await supabase
      .from("sondagem_unidade")
      .update({ excluido_em: null, ordem: ordem + 1 })
      .eq("projeto_id", projetoId)
      .in(
        "codigo",
        reativar.map((x) => x.codigo)
      );
    if (r.error) {
      logger.error({ err: r.error }, "[sondagem.unidades_admin.reativar]");
      return {
        ok: false,
        error: `${novas.length} unidade(s) adicionada(s), mas a reativação das arquivadas falhou. Clique em “Restaurar catálogo-padrão” de novo para concluir.`,
      };
    }
  }
  return { ok: true, adicionadas: novas.length, reativadas: reativar.map((x) => x.nome) };
}

/** `null` = ids são exatamente as ativas; senão a mensagem do problema. */
export function conferirConjunto(ids: readonly string[], ativos: readonly string[]): string | null {
  if (new Set(ids).size !== ids.length) return "A lista de ordenação tem unidades repetidas.";
  const set = new Set(ativos);
  if (ids.some((i) => !set.has(i))) return "A lista de ordenação tem unidade que não é desta concessão.";
  if (ids.length !== set.size) return "A lista de ordenação não cobre todas as unidades da concessão. Recarregue a página.";
  return null;
}

/**
 * Grava `ordem = índice + 1` para a lista completa. Conexão do dono + transação:
 * a RLS não oferece escrita em lote, e várias requisições soltas deixariam a
 * ordem pela metade se uma falhasse. As autorizações (admin + concessão visível)
 * já foram feitas pela action; a transação trava as linhas ativas (`for update`),
 * confere o conjunto de ids contra elas e só então renumera.
 */
export async function reordenarUnidades(projetoId: string, ids: string[]): Promise<Resultado> {
  try {
    const erro = await adminSql().begin(async (tx) => {
      const ativas = (await tx`
        select id from public.sondagem_unidade
        where projeto_id = ${projetoId} and excluido_em is null
        for update`) as unknown as { id: string }[];
      const problema = conferirConjunto(ids, ativas.map((a) => a.id));
      if (problema) return problema;
      for (let i = 0; i < ids.length; i++) {
        await tx`update public.sondagem_unidade set ordem = ${i + 1}
                 where id = ${ids[i]} and projeto_id = ${projetoId} and excluido_em is null`;
      }
      return null;
    });
    return erro ? { ok: false, error: erro } : { ok: true };
  } catch (err) {
    logger.error({ err }, "[sondagem.unidades_admin.reordenar]");
    return { ok: false, error: "Falha ao salvar a ordem. Nada foi alterado." };
  }
}
