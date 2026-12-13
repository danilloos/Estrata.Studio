/**
 * Computação de checklist de ensaios por fase — T-32.
 *
 * Função pura que, dado (fase, família, camada?, ensaios realizados), retorna
 * o checklist de ensaios obrigatórios: quais foram realizados, quais pendentes.
 * Reusável por UI (ChecklistEnsaios component) e pelo motor de pendências.
 *
 * **Liberação é manual** (decisão de produto): o checklist é informativo —
 * mostra o que falta, mas não bloqueia dados. O gate formal é um botão de
 * transição de status acionado pelo gestor (mesmo padrão LoteStatusActions).
 */

import type { EnsaioFamilia } from "@/lib/ensaio/status";
import { getFaseSpec, type CamadaPavimento, type FaseExecutiva } from "./etapas_macro";

// ----------------------------------------------------------------------------
// Tipos
// ----------------------------------------------------------------------------

/**
 * Input: ensaio realizado vinculado à entidade-âncora da fase.
 * Campos mínimos para resolver o checklist (não precisa da ficha completa).
 */
export interface EnsaioRealizadoChecklist {
  /** `ensaio.tipo` (match case-insensitive com o catálogo). */
  tipo: string;
  /** `ensaio.parecer` — null quando ainda não avaliado. */
  parecer: "aprovado" | "reprovado" | "em_curso" | "repetir" | null;
}

export interface ChecklistItem {
  /** Ensaio obrigatório (do catálogo de fases). */
  obrigatorio: {
    tipo: string;
    fe_code: string;
    norma: string;
    label: string;
  };
  /** Foi realizado (existe ensaio deste tipo vinculado)? */
  realizado: boolean;
  /** Parecer do ensaio realizado (null se não realizado ou sem parecer). */
  parecer: EnsaioRealizadoChecklist["parecer"];
  /**
   * Estado derivado para UI:
   *   - "ok"           = realizado e aprovado
   *   - "atencao"      = realizado mas em_curso/repetir (ainda não avaliado)
   *   "reprovado"      = realizado mas reprovado
   *   - "pendente"     = não realizado
   */
  estado: "ok" | "atencao" | "reprovado" | "pendente";
}

export interface ChecklistResultado {
  fase: FaseExecutiva;
  familia: EnsaioFamilia;
  camada: CamadaPavimento | null;
  itens: ChecklistItem[];
  /** Contagem resumo para KPIs/badges. */
  resumo: {
    total: number;
    ok: number;
    pendentes: number;
    atencao: number;
    reprovados: number;
  };
  /**
   * Todos os obrigatórios realizados e aprovados? (gate sugerido para UI
   * destacar o botão de liberação — mas a liberação em si é decisão humana.)
   */
  prontoParaLiberar: boolean;
}

// ----------------------------------------------------------------------------
// Computação
// ----------------------------------------------------------------------------

/**
 * Computa o checklist de ensaios obrigatórios para uma fase.
 *
 * @param fase        Fase executiva (dosagem/usinagem/aplicacao).
 * @param familia     Família de ensaio.
 * @param camada      Camada do pavimento (obrigatória para aplicacao; ignorada nas demais).
 * @param realizados  Ensaios já cadastrados e vinculados à entidade-âncora.
 * @returns           Checklist, ou `null` se não houver spec para (fase, familia, camada).
 */
export function computeChecklist(
  fase: FaseExecutiva,
  familia: EnsaioFamilia,
  camada: CamadaPavimento | null,
  realizados: readonly EnsaioRealizadoChecklist[]
): ChecklistResultado | null {
  const spec = getFaseSpec(fase, familia, camada);
  if (!spec) return null;

  const itens: ChecklistItem[] = spec.ensaios.map((obrig) => {
    // Match case-insensitive (mesma convenção do ensaio_catalogo / pendências).
    const normObrig = obrig.tipo.trim().toLowerCase();
    const realizado = realizados.find(
      (r) => r.tipo.trim().toLowerCase() === normObrig
    );
    const realizadoBool = !!realizado;
    const parecer = realizado?.parecer ?? null;

    let estado: ChecklistItem["estado"];
    if (!realizadoBool) {
      estado = "pendente";
    } else if (parecer === "aprovado") {
      estado = "ok";
    } else if (parecer === "reprovado") {
      estado = "reprovado";
    } else {
      // em_curso, repetir, ou null (sem parecer ainda)
      estado = "atencao";
    }

    return {
      obrigatorio: obrig,
      realizado: realizadoBool,
      parecer,
      estado,
    };
  });

  const resumo = {
    total: itens.length,
    ok: itens.filter((i) => i.estado === "ok").length,
    pendentes: itens.filter((i) => i.estado === "pendente").length,
    atencao: itens.filter((i) => i.estado === "atencao").length,
    reprovados: itens.filter((i) => i.estado === "reprovado").length,
  };

  return {
    fase,
    familia,
    camada,
    itens,
    resumo,
    prontoParaLiberar:
      resumo.total > 0 && resumo.ok === resumo.total && resumo.pendentes === 0,
  };
}
