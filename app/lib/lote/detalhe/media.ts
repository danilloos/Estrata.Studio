import "server-only";
import { criterioMediaLote, type CriterioMediaLoteResultado } from "@/lib/domain/usinagem/media_lote";
import { NORMA_TOLERANCIA_TEOR } from "@/lib/domain/usinagem/constants";
import { getLimiteEfetivo } from "@/lib/limite_aceite/queries";
import type { ParametroNcMediaLote } from "@/lib/tarefa/nc/status";
import { listFichasMediaDoLote } from "./queries";

/**
 * Média do lote (T-227 S4, DECISÃO-64) por parâmetro: fichas do lote + tolerância
 * efetiva da média. Usada pela página (selo) e pela action de abrir NC (que
 * recalcula no servidor, sem confiar no navegador).
 */
export async function calcularMediasLote(
  obraId: string,
  loteId: string
): Promise<{
  medias: Record<ParametroNcMediaLote, CriterioMediaLoteResultado>;
  /** A leitura das fichas falhou: a média sai "não avaliada" e a action não deve tratar como reprovação. */
  leituraFalhou: boolean;
}> {
  const [fichas, limiteTeor, limiteEspessura] = await Promise.all([
    listFichasMediaDoLote(loteId),
    getLimiteEfetivo(obraId, "tolerancia_teor_contrato"),
    getLimiteEfetivo(obraId, "tolerancia_espessura"),
  ]);
  // A média nunca é mais frouxa que o limite individual (a norma e a obra só apertam).
  return {
    leituraFalhou: fichas.leituraFalhou,
    medias: {
      teor: criterioMediaLote({
        fichas: fichas.teor,
        tolerancia: Math.min(limiteTeor.tolerancia_media_pct, limiteTeor.tolerancia_pct),
        unidade: "p.p.",
        norma: NORMA_TOLERANCIA_TEOR,
      }),
      espessura: criterioMediaLote({
        fichas: fichas.espessura,
        tolerancia: Math.min(limiteEspessura.tol_media_percent, limiteEspessura.tol_percent),
        unidade: "%",
      }),
    },
  };
}
