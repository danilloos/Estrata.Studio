import "server-only";
import type { ContagemFichas } from "@/lib/domain/obra/painel";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";

const ABERTAS = ["rascunho", "em_coleta", "em_ensaio"];

/**
 * T-210 — fichas por concessão para o dashboard geral (§Home-Obras §14 D4).
 * Só contagens (`head: true`), pelo cliente do usuário (RLS): nenhuma linha
 * trafega e não há teto de linhas do serviço de dados. `ficha_en_saio` não tem
 * projeto_id; o filtro passa pela obra (`obra!inner`). Falha = null: a tela
 * avisa em vez de mostrar zeros.
 */
export async function carregarContagemFichas(projetoIds: string[]): Promise<ContagemFichas[] | null> {
  if (projetoIds.length === 0) return [];
  const supabase = await createServerClient();
  const contar = (projetoId: string, status?: string | string[]) => {
    let q = supabase
      .from("ficha_en_saio")
      .select("id, obra!inner(projeto_id)", { count: "exact", head: true })
      .eq("obra.projeto_id", projetoId)
      .is("excluido_em", null);
    if (Array.isArray(status)) q = q.in("status", status);
    else if (status) q = q.eq("status", status);
    return q;
  };
  try {
    return await Promise.all(
      projetoIds.map(async (projeto_id) => {
        const [total, reprovadas, abertas] = await Promise.all([
          contar(projeto_id), contar(projeto_id, "reprovado"), contar(projeto_id, ABERTAS),
        ]);
        const erro = total.error ?? reprovadas.error ?? abertas.error;
        if (erro) throw erro;
        return { projeto_id, total: total.count ?? 0, reprovadas: reprovadas.count ?? 0, abertas: abertas.count ?? 0 };
      }),
    );
  } catch (err) {
    logger.warn({ err }, "[obra.painel] contagem de fichas indisponível");
    return null;
  }
}
