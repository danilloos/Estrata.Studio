import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { updateFichaBody } from "@/lib/ficha/queries";
import { brutoDeProjeto, valoresDeProjeto } from "@/lib/ficha/valores_projeto";
import { leitorGmm } from "@/lib/ficha/gmm_leitura";
import { calcularFicha } from "@/lib/ficha/calculo";
import { FICHA_STATUS_TERMINAIS } from "@/lib/ficha/status";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";
import { LIM_POR_FICHA } from "@/lib/limite_aceite/ficha_gates";
import { LIMITE_PARAMETROS, type LimiteTipo } from "@/lib/limite_aceite/schema";

/**
 * Recálculo das fichas abertas depois de uma calibração (T-227 S2.3, C7/C29).
 * Só fichas NÃO terminais; `atributos` ficam como estão — muda `resultado_calc`,
 * `inconsistencias` e `limites_aplicados` (e `resultado_bruto` só onde o traço herda a curva, T-245).
 *
 * ponytail: síncrono, sem fila nem teto. O volume de fichas abertas por
 * obra é pequeno; se passar de alguns milhares, mover para job.
 */
export async function recalcularFichasAbertas(args: {
  obraId: string | null;
  tipo: LimiteTipo;
  /** Progresso: (0, total) no início e (feito, total) ao fim de cada ficha. Não deve lançar. */
  aoProgresso?: (feito: number, total: number) => void | Promise<void>;
}): Promise<{ recalculadas: number; falhas: number }> {
  const lims = new Set(LIMITE_PARAMETROS.filter((p) => p.tipo === args.tipo && p.lim).map((p) => p.lim as string));
  const feCodes = Object.entries(LIM_POR_FICHA)
    .filter(([, l]) => l.some((x) => lims.has(x)))
    .map(([fe]) => fe);
  if (feCodes.length === 0) {
    await args.aoProgresso?.(0, 0);
    return { recalculadas: 0, falhas: 0 };
  }

  const supabase = await createServerClient();
  let query = supabase
    .from("ficha_en_saio")
    .select("id, obra_id, fe_code, variante, status, versao, projeto_dosagem_id, atributos, resultado_bruto, resultado_calc")
    .is("excluido_em", null)
    .in("fe_code", feCodes)
    .not("status", "in", `(${FICHA_STATUS_TERMINAIS.join(",")})`);
  if (args.obraId) query = query.eq("obra_id", args.obraId);
  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const fichas = data ?? [];
  await args.aoProgresso?.(0, fichas.length);
  let recalculadas = 0;
  let falhas = 0;
  let feito = 0;
  const lerGmm = leitorGmm();
  for (const f of fichas) {
    try {
      const spec = getSpec(f.fe_code as string, (f.variante as string | null) ?? undefined);
      if (!spec) continue;
      const brutoProjeto = await brutoDeProjeto(f.fe_code as string, f.projeto_dosagem_id as string | null);
      const c = await calcularFicha({
        feCode: f.fe_code as string,
        variante: (f.variante as string | null) ?? null,
        obraId: f.obra_id as string,
        atributos: (f.atributos ?? {}) as Record<string, unknown>,
        resultadoBruto: (f.resultado_bruto ?? {}) as Record<string, unknown>,
        valoresProjeto: await valoresDeProjeto(f.fe_code as string, f.projeto_dosagem_id as string | null),
        brutoProjeto,
        gmm: await lerGmm(f.fe_code as string, f.obra_id as string, f.projeto_dosagem_id as string | null),
      });
      const resultadoCalc = c.resultadoCalc;
      const fe02 = { invalida: c.fe02Invalida };
      const res = await updateFichaBody(
        f.id as string,
        f.obra_id as string,
        {
          resultado_calc: resultadoCalc,
          inconsistencias: c.inconsistencias,
          limites_aplicados: c.limites,
          // T-245: a curva do traço é a autoridade; grava o bruto só quando o traço a herda.
          ...(Object.keys(brutoProjeto).length > 0 || c.gmmAplicada ? { resultado_bruto: c.resultadoBruto } : {}),
          // Grava só a ligação solta sobre os atributos lidos. Diferente da grade de propósito: o recálculo
          // nunca regrava atributos (valor de traço entra só no cálculo, como nas fichas com FE02 válida).
          ...(fe02.invalida
            ? { atributos: { ...((f.atributos ?? {}) as Record<string, unknown>), fe02_ref_id: null } }
            : c.gmmAplicada
              ? { atributos: { ...((f.atributos ?? {}) as Record<string, unknown>), ...c.gmmAplicada.atributos } }
              : {}),
        },
        f.versao as number
      );
      if (res.error || !res.id) {
        falhas++;
        continue;
      }
      if (JSON.stringify(resultadoCalc) !== JSON.stringify(f.resultado_calc ?? {})) recalculadas++;
    } catch {
      falhas++;
    } finally {
      feito++;
      await args.aoProgresso?.(feito, fichas.length);
    }
  }
  return { recalculadas, falhas };
}
