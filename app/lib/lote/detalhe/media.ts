import "server-only";
import {
  criterioMediaLote,
  situacaoDosCriterios,
  type CriterioMediaLoteResultado,
  type FichaMediaLote,
  type SituacaoLaboratorio,
} from "@/lib/domain/usinagem/media_lote";
import { NORMA_TOLERANCIA_TEOR } from "@/lib/domain/usinagem/constants";
import { getLimiteEfetivo } from "@/lib/limite_aceite/queries";
import type { ParametroNcMediaLote } from "@/lib/tarefa/nc/status";
import { listFichasMediaDoLote, listFichasMediaDosLotes } from "./queries";

/**
 * Média do lote (T-227 S4, DECISÃO-64) por parâmetro: fichas do lote + tolerância
 * efetiva da média. Usada pela página (selo) e pela action de abrir NC (que
 * recalcula no servidor, sem confiar no navegador).
 */
export async function calcularMediasLote(
  obraId: string,
  loteId: string,
  comoDono = false
): Promise<{
  medias: Record<ParametroNcMediaLote, CriterioMediaLoteResultado>;
  /** A leitura das fichas falhou: a média sai "não avaliada" e a action não deve tratar como reprovação. */
  leituraFalhou: boolean;
}> {
  const [fichas, limiteTeor, limiteEspessura] = await Promise.all([
    listFichasMediaDoLote(loteId, comoDono ? { comoDono: { obraId } } : undefined),
    getLimiteEfetivo(obraId, "tolerancia_teor_contrato"),
    getLimiteEfetivo(obraId, "tolerancia_espessura"),
  ]);
  return { leituraFalhou: fichas.leituraFalhou, medias: criteriosDaMedia(fichas, limiteTeor, limiteEspessura) };
}

type LimiteTeor = Awaited<ReturnType<typeof getLimiteEfetivo<"tolerancia_teor_contrato">>>;
type LimiteEspessura = Awaited<ReturnType<typeof getLimiteEfetivo<"tolerancia_espessura">>>;

/** Regra única da média do lote (detalhe e lista): a média nunca é mais frouxa que o limite individual. */
function criteriosDaMedia(
  fichas: { teor: FichaMediaLote[]; espessura: FichaMediaLote[] },
  limiteTeor: LimiteTeor,
  limiteEspessura: LimiteEspessura
): Record<ParametroNcMediaLote, CriterioMediaLoteResultado> {
  return {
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
  };
}

/**
 * Situação do laboratório do lote para quem NÃO vê relatórios (fiscal da usina): só a palavra, sem média,
 * sem ficha, sem número. Mesma regra da média do lote (`calcularMediasLote`); a leitura das fichas vai pela
 * conexão do dono, travada no lote e na obra. O CHAMADOR confirma antes que o usuário acessa o lote
 * (`getLoteById` pela RLS). Leitura falha = aguardando (nunca aprova nem reprova no escuro).
 */
export async function situacaoLaboratorioLote(obraId: string, loteId: string): Promise<SituacaoLaboratorio> {
  const { medias, leituraFalhou } = await calcularMediasLote(obraId, loteId, true);
  if (leituraFalhou) return "aguardando";
  return situacaoDosCriterios([medias.teor.status, medias.espessura.status]);
}

/**
 * Mesma situação para VÁRIOS lotes (lista de lotes do fiscal da usina): UMA leitura das fichas de todos os lotes
 * e os dois limites lidos uma vez, em vez de uma leitura por linha. Mesma regra do detalhe (`criteriosDaMedia`).
 * O CHAMADOR passa só lotes que o usuário acabou de ler pela RLS. Lote sem ficha e leitura falha = aguardando.
 */
export async function situacoesLaboratorioDosLotes(
  obraId: string,
  loteIds: readonly string[]
): Promise<Map<string, SituacaoLaboratorio>> {
  const situacoes = new Map<string, SituacaoLaboratorio>();
  if (loteIds.length === 0) return situacoes;
  const [fichas, limiteTeor, limiteEspessura] = await Promise.all([
    listFichasMediaDosLotes(loteIds, obraId),
    getLimiteEfetivo(obraId, "tolerancia_teor_contrato"),
    getLimiteEfetivo(obraId, "tolerancia_espessura"),
  ]);
  for (const id of loteIds) {
    if (fichas.leituraFalhou) {
      situacoes.set(id, "aguardando");
      continue;
    }
    const medias = criteriosDaMedia(fichas.porLote.get(id) ?? { teor: [], espessura: [] }, limiteTeor, limiteEspessura);
    situacoes.set(id, situacaoDosCriterios([medias.teor.status, medias.espessura.status]));
  }
  return situacoes;
}
