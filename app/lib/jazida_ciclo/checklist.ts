import { getChecklistEtapa, type ChecklistEtapaRow } from "@/lib/domain/jazida_catalogo";
import type { PontoEtapa } from "@/lib/jazida/schema";
import { etapaParaNumero, type EvidenciaStatusRow } from "./schema";

/**
 * Checklist automático por etapa (T-122a) — funções puras, sem IO.
 *
 * Cruza os requisitos documentais verbatim da IN §5 (catálogo T-119) com o
 * status das evidências cadastradas na `jazida_evidencia` (mig 0063).
 *
 * Espelha `SPECS-Pavicycle.studio.md §Jazidas §3`.
 */

export type SituacaoRequisito =
  | "atendido"
  | "parcial"
  | "ausente"
  | "conflitante"
  | "nao_avaliado"
  | "nao_aplicavel"
  /** Requisito de processo/registro sem contraparte na matriz de evidências. */
  | "sem_vinculo";

export const SITUACAO_LABEL: Readonly<Record<SituacaoRequisito, string>> = Object.freeze({
  atendido: "Atendido",
  parcial: "Parcial",
  ausente: "Ausente",
  conflitante: "Conflitante",
  nao_avaliado: "Não avaliado",
  nao_aplicavel: "Não aplicável",
  sem_vinculo: "Verificação manual",
});

/**
 * Severidade para agregar um requisito que vincula vários itens: o PIOR
 * vence. `nao_avaliado` é pior que `parcial` de propósito — parcial é
 * progresso conhecido, silêncio é desconhecido (a mesma distinção que o
 * motor T-120 faz para o teto de conferência).
 */
const SEVERIDADE: Readonly<Record<string, number>> = Object.freeze({
  conflitante: 5,
  ausente: 4,
  nao_avaliado: 3,
  parcial: 2,
  ok: 1,
});

export interface ChecklistLinha {
  requisito: string;
  itemKeys: readonly string[];
  condicional: boolean;
  situacao: SituacaoRequisito;
}

export interface ChecklistResumo {
  /** Requisitos com vínculo na matriz e aplicáveis — denominador honesto. */
  verificaveis: number;
  atendidos: number;
  /** Verificáveis não atendidos, excluindo condicionais (não geram NC sozinhos). */
  pendencias: number;
  /** Requisitos de processo — conferência humana, fora do cálculo automático. */
  manuais: number;
}

export interface ChecklistEtapaResultado {
  linhas: ChecklistLinha[];
  resumo: ChecklistResumo;
}

/**
 * Agrega o status dos itens vinculados a um requisito.
 *
 * `nao_aplicavel` é NEUTRO, não penaliza: itens assim são ignorados na
 * agregação — é o que faz o par "Anexo 2A **ou** 2B" funcionar sem semântica
 * especial, já que `resolverObrigatoriedade` (T-119) marca o anexo da outra
 * origem como não aplicável. Se TODOS forem não aplicáveis, o requisito
 * inteiro é não aplicável.
 *
 * Item sem linha cadastrada conta como `nao_avaliado` — o default da mig 0063
 * e a regra do domínio: silêncio documental nunca é presumido como ausência.
 */
function agregarSituacao(
  itemKeys: readonly string[],
  statusPorItem: ReadonlyMap<string, string>
): SituacaoRequisito {
  if (itemKeys.length === 0) return "sem_vinculo";

  const relevantes = itemKeys
    .map((k) => statusPorItem.get(k) ?? "nao_avaliado")
    .filter((s) => s !== "nao_aplicavel");

  if (relevantes.length === 0) return "nao_aplicavel";

  const pior = relevantes.reduce((acc, s) =>
    (SEVERIDADE[s] ?? SEVERIDADE.nao_avaliado) > (SEVERIDADE[acc] ?? SEVERIDADE.nao_avaliado)
      ? s
      : acc
  );

  return pior === "ok" ? "atendido" : (pior as SituacaoRequisito);
}

export function computeChecklistEtapa(
  etapa: PontoEtapa,
  evidencias: readonly EvidenciaStatusRow[]
): ChecklistEtapaResultado {
  const statusPorItem = new Map(evidencias.map((e) => [e.item_key, e.status]));
  const requisitos: readonly ChecklistEtapaRow[] = getChecklistEtapa(etapaParaNumero(etapa));

  const linhas: ChecklistLinha[] = requisitos.map((r) => {
    const itemKeys = r.itemKeys ?? [];
    return {
      requisito: r.requisito,
      itemKeys,
      condicional: Boolean(r.condicional),
      situacao: agregarSituacao(itemKeys, statusPorItem),
    };
  });

  const verificaveis = linhas.filter(
    (l) => l.situacao !== "sem_vinculo" && l.situacao !== "nao_aplicavel"
  );

  return {
    linhas,
    resumo: {
      verificaveis: verificaveis.length,
      atendidos: verificaveis.filter((l) => l.situacao === "atendido").length,
      pendencias: verificaveis.filter((l) => !l.condicional && l.situacao !== "atendido")
        .length,
      manuais: linhas.filter((l) => l.situacao === "sem_vinculo").length,
    },
  };
}
