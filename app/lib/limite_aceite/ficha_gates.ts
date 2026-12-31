import "server-only";

import { getLimiteEfetivo, lerLimitesDoUsuario } from "./queries";
import { LIM_POR_FICHA, limsDaFicha } from "./ficha_lims";
import { LIMITE_NORMATIVO_DEFAULTS, LIMITE_PARAMETROS, type LimiteAceiteRow, type LimiteTipo } from "./schema";

export { LIM_POR_FICHA };

/** Limites configuráveis achatados por ficha em `lim_*` (T-91, T-182, T-187, T-227).
 * Server-only: nunca confia em config vinda do cliente. Ficha sem gate → `{}`. */
export async function getLimitesFichaFlatValues(
  feCode: string,
  obraId: string | null,
  variante?: string | null,
  /** Linhas já lidas por `lerLimitesDoUsuario` (quem pede várias fichas ou obras lê uma vez só). */
  lidas?: LimiteAceiteRow[]
): Promise<Record<string, number>> {
  const lims = limsDaFicha(feCode, variante);
  if (lims.length === 0) return {};

  const params = LIMITE_PARAMETROS.filter((p) => p.lim !== null && lims.includes(p.lim));
  const tipos = [...new Set(params.map((p) => p.tipo))];
  // Uma leitura das linhas para todos os tipos (antes, uma por tipo).
  const linhas = lidas ?? (await lerLimitesDoUsuario());
  const valores = new Map<LimiteTipo, Record<string, number>>(
    await Promise.all(
      tipos.map(async (t) => [t, (await getLimiteEfetivo(obraId, t, linhas)) as Record<string, number>] as const)
    )
  );

  const out: Record<string, number> = {};
  // getLimiteEfetivo já completa campo ausente em camadas (norma ← tenant ← obra).
  for (const p of params) {
    const v = valores.get(p.tipo)![p.campo];
    // Linha gravada com valor não numérico (legado/manual) não anula o limite: cai na norma.
    out[p.lim as string] =
      typeof v === "number" ? v : (LIMITE_NORMATIVO_DEFAULTS[p.tipo] as Record<string, number>)[p.campo];
  }
  return out;
}
