import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { updateFichaBody } from "@/lib/ficha/queries";
import { brutoDeProjeto, valoresDeProjeto, CURVA_DE_PROJETO } from "@/lib/ficha/valores_projeto";
import { leitorGmm } from "@/lib/ficha/gmm_leitura";
import { calcularFicha } from "@/lib/ficha/calculo";
import { isFichaStatusTerminal } from "@/lib/ficha/status";
import { getSpec } from "@/lib/domain/ficha_catalogo/_helpers";

export interface ResultadoRecalculoTraco {
  total: number;
  /** Fichas abertas cujo resultado mudaria com a curva do traço. */
  mudariamAbertas: number;
  /** Fichas validadas/reprovadas que mudariam: NUNCA regravadas aqui (laudo emitido), só contadas. */
  mudariamTerminais: number;
  recalculadas: number;
  falhas: number;
}

/**
 * Recálculo das fichas de um traço depois de a curva de projeto mudar (T-245 C3, SPECS §Curva-Projeto).
 *
 * `simular: true` só conta (dry-run). `simular: false` regrava as fichas ABERTAS que mudam — bruto com a curva
 * do traço e cálculo novo, como nova versão pelo caminho normal (`updateFichaBody`, trilha de auditoria).
 * Ficha terminal (validada/reprovada) não é tocada: laudo emitido só muda por decisão do gestor, não por job.
 *
 * ponytail: síncrono, sem fila; fichas de um traço são poucas. Se passar de alguns milhares, mover para job.
 */
export async function recalcularFichasDoTraco(args: {
  dosagemId: string;
  simular: boolean;
}): Promise<ResultadoRecalculoTraco> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("id, obra_id, fe_code, variante, status, versao, projeto_dosagem_id, atributos, resultado_bruto, resultado_calc")
    .is("excluido_em", null)
    .eq("projeto_dosagem_id", args.dosagemId);
  if (error) throw new Error(error.message);

  const fichas = (data ?? []).filter((f) => (f.fe_code as string) in CURVA_DE_PROJETO);
  const out: ResultadoRecalculoTraco = { total: fichas.length, mudariamAbertas: 0, mudariamTerminais: 0, recalculadas: 0, falhas: 0 };

  const lerGmm = leitorGmm();
  for (const f of fichas) {
    try {
      const feCode = f.fe_code as string;
      const variante = (f.variante as string | null) ?? null;
      if (!getSpec(feCode, variante ?? undefined)) continue;
      const brutoProjeto = await brutoDeProjeto(feCode, args.dosagemId);
      if (Object.keys(brutoProjeto).length === 0) continue; // traço sem curva completa: ficha segue como está
      const c = await calcularFicha({
        feCode,
        variante,
        obraId: f.obra_id as string,
        atributos: (f.atributos ?? {}) as Record<string, unknown>,
        resultadoBruto: (f.resultado_bruto ?? {}) as Record<string, unknown>,
        valoresProjeto: await valoresDeProjeto(feCode, args.dosagemId),
        brutoProjeto,
        gmm: isFichaStatusTerminal(f.status as string) ? undefined : await lerGmm(feCode, f.obra_id as string, args.dosagemId),
      });
      const muda = JSON.stringify(c.resultadoCalc) !== JSON.stringify(f.resultado_calc ?? {});
      if (!muda) continue;
      if (isFichaStatusTerminal(f.status as string)) {
        out.mudariamTerminais++;
        continue;
      }
      out.mudariamAbertas++;
      if (args.simular) continue;
      const res = await updateFichaBody(
        f.id as string,
        f.obra_id as string,
        {
          resultado_bruto: c.resultadoBruto,
          ...(c.gmmAplicada ? { atributos: { ...((f.atributos ?? {}) as Record<string, unknown>), ...c.gmmAplicada.atributos } } : {}),
          resultado_calc: c.resultadoCalc,
          inconsistencias: c.inconsistencias,
          limites_aplicados: c.limites,
        },
        f.versao as number
      );
      if (res.error || !res.id) out.falhas++;
      else out.recalculadas++;
    } catch {
      out.falhas++;
    }
  }
  return out;
}
