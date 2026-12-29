import "server-only";

import { createServerClient } from "@/lib/supabase-server";
import { updateFichaBody } from "@/lib/ficha/queries";
import { brutoDeProjeto, valoresDeProjeto } from "@/lib/ficha/valores_projeto";
import { calcularFicha } from "@/lib/ficha/calculo";
import { listarGmmValidadas } from "@/lib/ficha/gmm_leitura";
import { CAMPO_GMM } from "@/lib/ficha/gmm_ref";
import { FICHA_STATUS_TERMINAIS } from "@/lib/ficha/status";
import { logger } from "@/lib/logger";

/**
 * Leva o valor de um ensaio de densidade máxima (FE34) que acabou de ser validado, ou de deixar de valer, às fichas
 * ABERTAS da obra que o usam: mesmo traço no automático, ou escolhido na lista. Ficha validada não muda (DECISÃO-474).
 *
 * ponytail: síncrono; fichas abertas da obra são poucas.
 */
export async function recalcularFichasDaGmm(ensaio: { id: string; tracoId: string | null }, obraId: string): Promise<{ recalculadas: number; falhas: number }> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("ficha_en_saio")
    .select("id, fe_code, variante, versao, projeto_dosagem_id, atributos, resultado_bruto")
    .eq("obra_id", obraId)
    .in("fe_code", Object.keys(CAMPO_GMM))
    .is("excluido_em", null)
    .not("status", "in", `(${FICHA_STATUS_TERMINAIS.join(",")})`);
  if (error) throw new Error(error.message);

  const fichas = (data ?? []).filter((f) => {
    const ref = ((f.atributos ?? {}) as Record<string, unknown>).gmm_ref_id;
    return ref ? ref === ensaio.id : ensaio.tracoId !== null && f.projeto_dosagem_id === ensaio.tracoId;
  });
  const out = { recalculadas: 0, falhas: 0 };
  if (fichas.length === 0) return out;
  const opcoes = await listarGmmValidadas(obraId);
  if (!opcoes) return { recalculadas: 0, falhas: fichas.length };

  for (const f of fichas) {
    const feCode = f.fe_code as string;
    const tracoId = (f.projeto_dosagem_id as string | null) ?? null;
    const atributos = (f.atributos ?? {}) as Record<string, unknown>;
    try {
      const c = await calcularFicha({
        feCode,
        variante: (f.variante as string | null) ?? null,
        obraId,
        atributos,
        resultadoBruto: (f.resultado_bruto ?? {}) as Record<string, unknown>,
        valoresProjeto: await valoresDeProjeto(feCode, tracoId),
        brutoProjeto: await brutoDeProjeto(feCode, tracoId),
        gmm: { tracoId, opcoes },
      });
      if (!c.gmmAplicada) continue;
      const r = await updateFichaBody(
        f.id as string,
        obraId,
        {
          atributos: { ...atributos, ...c.gmmAplicada.atributos },
          resultado_bruto: c.resultadoBruto,
          resultado_calc: c.resultadoCalc,
          inconsistencias: c.inconsistencias,
          limites_aplicados: c.limites,
        },
        f.versao as number
      );
      if (r.error || !r.id) out.falhas++;
      else out.recalculadas++;
    } catch (err) {
      logger.warn({ err, fichaId: f.id }, "[ficha.recalcularFichasDaGmm]");
      out.falhas++;
    }
  }
  return out;
}
