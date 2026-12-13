import type { ConclusaoViabilidade } from "@/lib/domain/jazida_catalogo";
import type { JazidaDashboardRow } from "./schema";
import type { PontoEtapa } from "@/lib/jazida/schema";

/**
 * Dashboard gerencial de jazidas (T-124) — filtro e agregação puros, sem
 * IO/DOM. O mapa (camadas coloridas) e a tabela decisória consomem
 * `filtrarJazidasDashboard`; os cartões KPI consomem `contarPorConclusao`.
 */

/** `"sem_analise"` cobre `conclusao_viabilidade === null` — jazida sem
 * revisão ativa ainda, não é um 5º valor do enum do banco. */
export type FiltroConclusao = ConclusaoViabilidade | "sem_analise";

export interface FiltrosDashboard {
  etapa?: PontoEtapa;
  conclusao?: FiltroConclusao;
  municipio?: string;
  rodovia?: string;
}

export function filtrarJazidasDashboard(
  rows: readonly JazidaDashboardRow[],
  filtros: FiltrosDashboard
): JazidaDashboardRow[] {
  return rows.filter((r) => {
    if (filtros.etapa && r.etapa_atual !== filtros.etapa) return false;
    if (filtros.conclusao) {
      const conclusaoRow = r.conclusao_viabilidade ?? "sem_analise";
      if (conclusaoRow !== filtros.conclusao) return false;
    }
    if (filtros.municipio && !(r.municipio ?? "").toLowerCase().includes(filtros.municipio.toLowerCase())) {
      return false;
    }
    if (filtros.rodovia && !(r.rodovia ?? "").toLowerCase().includes(filtros.rodovia.toLowerCase())) {
      return false;
    }
    return true;
  });
}

export type ContagemPorConclusao = Record<FiltroConclusao, number>;

export function contarPorConclusao(rows: readonly JazidaDashboardRow[]): ContagemPorConclusao {
  const contagem: ContagemPorConclusao = {
    viavel: 0,
    viavel_com_restricoes: 0,
    inviavel: 0,
    inconclusiva: 0,
    sem_analise: 0,
  };
  for (const r of rows) {
    const chave = r.conclusao_viabilidade ?? "sem_analise";
    contagem[chave] += 1;
  }
  return contagem;
}
