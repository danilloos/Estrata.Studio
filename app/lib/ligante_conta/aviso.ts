import "server-only";
import { podeGerirLigante, podeGerirUsina } from "@/lib/auth";
import { lerContasResumo } from "./resumo";
import type { AvisoSaldo } from "./status";

/**
 * Contas com saldo baixo ou negativo nas usinas que a sessão gere (gestor ou administrador): o aviso da página inicial.
 * Nulo = nada a avisar. O saldo só é calculado para quem gere alguma usina com conta. Erro não derruba a página inicial:
 * `indisponivel` para quem gere a obra ativa, nulo para os outros.
 */
export async function contasComAviso(): Promise<AvisoSaldo | "indisponivel" | null> {
  const contas = await lerContasResumo(async (usinas) => {
    const gere = await Promise.all(usinas.map((u) => podeGerirLigante(u)));
    return usinas.filter((_, i) => gere[i]);
  });
  if (contas === null) return (await podeGerirUsina()) ? "indisponivel" : null;
  const saldoBaixo = contas.filter((c) => c.situacao === "saldo_baixo").length;
  const divergencia = contas.filter((c) => c.situacao === "divergencia").length;
  return saldoBaixo + divergencia > 0 ? { saldoBaixo, divergencia } : null;
}
