import { podeGerirLigante, podeMarcarLigante, podeReceberLigante } from "@/lib/auth";
import type { PodeLigante } from "./schema";

/** O que a sessão pode em cada usina: as mesmas funções que as actions usam, uma ida por usina. */
export async function permissoesPorUsina(usinaIds: readonly string[]): Promise<Record<string, PodeLigante>> {
  const unicas = [...new Set(usinaIds)];
  const linhas = await Promise.all(
    unicas.map(async (u) => {
      const [gerir, marcar, receber] = await Promise.all([podeGerirLigante(u), podeMarcarLigante(u), podeReceberLigante(u)]);
      return [u, { gerir, marcar, receber }] as const;
    })
  );
  return Object.fromEntries(linhas);
}
