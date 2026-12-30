/**
 * Plausibilidade da data de coleta da ficha. Puro: quem chama diz qual é "hoje" (use `hojeLocal()`, fuso da operação).
 *
 *   - Depois de hoje: impossível. O servidor RECUSA (bloqueio).
 *   - Mais de 60 dias antes de hoje: incomum. Grava; a tela pede conferência (aviso).
 *
 * Mesma ideia das faixas numéricas (`_faixas.ts`): impossível recusa, incomum avisa. Formato inválido ou vazio não é
 * julgado aqui (já é coberto pelo validador de formato e pela obrigatoriedade do campo).
 */

export const DIAS_ALERTA_DATA_COLETA = 60;

export type AvaliacaoDataColeta =
  | { readonly estado: "ok" }
  | { readonly estado: "aviso" | "bloqueio"; readonly mensagem: string };

const DIA_MS = 86_400_000;

/** Dias desde 1970 de uma data AAAA-MM-DD real; `null` se o texto não é uma data existente. */
function diaDe(texto: unknown): number | null {
  if (typeof texto !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(texto)) return null;
  const t = Date.parse(`${texto}T00:00:00Z`);
  if (Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== texto) return null;
  return t / DIA_MS;
}

export const MENSAGEM_DATA_COLETA_FUTURA = "A data da coleta não pode ser depois de hoje.";
export const MENSAGEM_DATA_COLETA_ANTIGA = `Coleta com mais de ${DIAS_ALERTA_DATA_COLETA} dias. Confira a data antes de salvar.`;

export function avaliarDataColeta(valor: unknown, hoje: string): AvaliacaoDataColeta {
  const dia = diaDe(valor);
  const ref = diaDe(hoje);
  if (dia === null || ref === null) return { estado: "ok" };
  if (dia > ref) return { estado: "bloqueio", mensagem: MENSAGEM_DATA_COLETA_FUTURA };
  if (ref - dia > DIAS_ALERTA_DATA_COLETA) return { estado: "aviso", mensagem: MENSAGEM_DATA_COLETA_ANTIGA };
  return { estado: "ok" };
}
