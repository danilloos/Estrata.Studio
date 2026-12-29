import "server-only";
import { podeGerirLigante } from "@/lib/auth";
import { lerPaginado, type ConsultaPaginavel } from "@/lib/db/paginar";
import { situacaoConta } from "@/lib/domain/ligante/conta";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { BANCO_ANTIGO } from "./queries";
import type { AvisoSaldo } from "./status";

/**
 * Contas com saldo baixo ou negativo nas usinas que a sessão gere (gestor ou administrador): o aviso da página inicial.
 * Nulo = nada a avisar. O saldo só é calculado para quem gere alguma usina com conta. Erro não derruba a página inicial.
 */
export async function contasComAviso(): Promise<AvisoSaldo | null> {
  const supabase = await createServerClient();
  const falha = (erro: unknown): null => {
    if (!BANCO_ANTIGO.has((erro as { code?: string } | null)?.code ?? "")) logger.warn({ err: erro }, "[ligante_conta.contasComAviso]");
    return null;
  };

  const contas = await lerPaginado<{ id: string; usina_id: string; minimo_t: string | number | null }>(
    () => supabase.from("ligante_conta").select("id, usina_id, minimo_t") as unknown as ConsultaPaginavel,
    ["id"]
  );
  if (!contas.ok) return falha(contas.error);

  const usinas = [...new Set(contas.rows.map((c) => c.usina_id))];
  const gere = await Promise.all(usinas.map((u) => podeGerirLigante(u)));
  const minhas = contas.rows.filter((c) => gere[usinas.indexOf(c.usina_id)]);
  if (minhas.length === 0) return null;

  const { data, error } = await supabase.rpc("ligante_contas");
  if (error) return falha(error);
  const saldoDe = new Map(((data ?? []) as { conta_id: string; saldo_t: string | number | null }[]).map((s) => [s.conta_id, s.saldo_t ?? null]));

  const situacoes = minhas.map((c) => {
    const saldo = saldoDe.get(c.id) ?? null;
    return situacaoConta({ saldoT: saldo === null ? null : Number(saldo), minimoT: c.minimo_t === null ? null : Number(c.minimo_t) });
  });
  const saldoBaixo = situacoes.filter((s) => s === "saldo_baixo").length;
  const divergencia = situacoes.filter((s) => s === "divergencia").length;
  return saldoBaixo + divergencia > 0 ? { saldoBaixo, divergencia } : null;
}
