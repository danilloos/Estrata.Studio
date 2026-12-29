import "server-only";
import { lerPaginado, type ConsultaPaginavel } from "@/lib/db/paginar";
import { situacaoConta, type SituacaoConta } from "@/lib/domain/ligante/conta";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { BANCO_ANTIGO } from "./queries";

export interface ContaResumo {
  id: string;
  usinaId: string;
  liganteNome: string;
  /** Nulo = conta ainda não aberta. */
  saldoT: number | null;
  situacao: SituacaoConta;
}

/**
 * Uma linha por conta que a sessão lê, com saldo e situação, em ordem do nome do ligante. `soDasUsinas` escolhe as usinas
 * antes de o saldo ser calculado. Nulo = não foi possível ler (a tela não pode confundir com "sem conta").
 */
export async function lerContasResumo(soDasUsinas?: (usinas: string[]) => Promise<string[]>): Promise<ContaResumo[] | null> {
  const supabase = await createServerClient();
  const falha = (erro: unknown): null => {
    if (!BANCO_ANTIGO.has((erro as { code?: string } | null)?.code ?? "")) logger.warn({ err: erro }, "[ligante_conta.lerContasResumo]");
    return null;
  };

  const lidas = await lerPaginado<{ id: string; usina_id: string; minimo_t: string | number | null; ligante: { nome: string } | null }>(
    () => supabase.from("ligante_conta").select("id, usina_id, minimo_t, ligante:ligante(nome)") as unknown as ConsultaPaginavel,
    ["id"]
  );
  if (!lidas.ok) return falha(lidas.error);

  let contas = lidas.rows;
  if (soDasUsinas && contas.length > 0) {
    const escolhidas = new Set(await soDasUsinas([...new Set(contas.map((c) => c.usina_id))]));
    contas = contas.filter((c) => escolhidas.has(c.usina_id));
  }
  if (contas.length === 0) return [];

  const { data, error } = await supabase.rpc("ligante_contas");
  if (error) return falha(error);
  const saldoDe = new Map(((data ?? []) as { conta_id: string; saldo_t: string | number | null }[]).map((s) => [s.conta_id, s.saldo_t]));

  return contas
    .map((c) => {
      const saldo = saldoDe.get(c.id) ?? null;
      const saldoT = saldo === null ? null : Number(saldo);
      return {
        id: c.id,
        usinaId: c.usina_id,
        liganteNome: c.ligante?.nome ?? "Ligante",
        saldoT,
        situacao: situacaoConta({ saldoT, minimoT: c.minimo_t === null ? null : Number(c.minimo_t) }),
      };
    })
    .sort((a, b) => a.liganteNome.localeCompare(b.liganteNome, "pt-BR"));
}
