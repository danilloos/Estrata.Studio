/**
 * Etapa corrente do wizard de implantação (T-169).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §9. Não existe tabela de
 * rascunho: cada etapa grava registro real, e a etapa corrente é DERIVADA do
 * que já existe no banco — a primeira pendência vence.
 */

export type Etapa = "concessao" | "malha" | "lotes" | "obras" | "segmentos" | "revisao";

export const ETAPAS: readonly { chave: Etapa; rotulo: string }[] = [
  { chave: "concessao", rotulo: "Concessão" },
  { chave: "malha", rotulo: "Malha" },
  { chave: "lotes", rotulo: "Lotes" },
  { chave: "obras", rotulo: "Obras" },
  { chave: "segmentos", rotulo: "Segmentos" },
  { chave: "revisao", rotulo: "Revisão" },
];

export interface EstadoImplantacao {
  concessaoId: string | null;
  marcos: number;
  /** % dos marcos cobertos por faixas de lote (verificarParticao, f5). */
  coberturaPct: number;
  obras: number;
  obrasSemSegmento: number;
}

export function etapaAtual(e: EstadoImplantacao): Etapa {
  if (!e.concessaoId) return "concessao";
  if (e.marcos === 0) return "malha";
  if (e.coberturaPct < 100) return "lotes";
  if (e.obras === 0) return "obras";
  if (e.obrasSemSegmento > 0) return "segmentos";
  return "revisao";
}
