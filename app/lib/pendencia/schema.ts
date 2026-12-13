import type { StatusBadgeStatus } from "@/lib/domain/types";

/**
 * Schema da tela Pendências (T-24 / Tela 12 design handoff).
 *
 * Tela derivada, sem estado próprio: agrega NCs (não-conformidades) das 4
 * fontes operacionais em uma visão consolidada. Cada origem contribui com
 * registros cujo status indicate ação humana necessária:
 *
 *   NF-e    — status "pendente" (sem vínculo) | "bloqueado" (NC detectada)
 *   Lote    — status "rascunho" (cadastro incompleto) | "bloqueado" (teor fora)
 *   Pilha   — status "atencao" (contaminação organica/inorganica)
 *   Ensaio  — parecer "reprovado" | "repetir"
 *
 * **`em_curso` (ensaio) deliberadamente fora**: é fluxo normal de execução,
 * não NC. Documentado para evitar regressão.
 *
 * **Sem persistência**: este módulo só define tipos + constantes de UI. A
 * agregação vive em `queries.ts` (composição server-side via Promise.all das
 * 4 `listXxx`). Não há migration envolvida — T-24 é pura composição sobre
 * schema existente (0003 lote / 0004 pilha / 0006 ensaio / 0011 retrofit
 * obra_id + a nota_fiscal desde 0002).
 *
 * Autoridade visual: `DESIGN.md` (tela de pendências, formato de data).
 */

/**
 * As 5 fontes que contribuem com pendências.
 *
 * As 4 primeiras (nfe, lote, pilha, ensaio) são DERIVADAS — filtros sobre
 * status NC de entidades existentes. A 5ª (`amarracao`) é COMPUTADA on-the-fly
 * em `queries.ts::computeAmarracoes` — diff entre lotes e ensaios exigidos
 * pelo catálogo `catalogo_ensaio_obrigatorio.ts`. Não há persistência: a
 * pendência desaparece quando o ensaio vinculado ao lote é inserido.
 */
export type PendenciaOrigemTipo =
  | "nfe"
  | "lote"
  | "pilha"
  | "ensaio"
  | "amarracao"
  | "amostragem";

/**
 * Linha consolidada exibida na DataTable da Tela 12.
 *
 * Cada registro é uma "NC" (não-conformidade) — algo que pede ação humana.
 * Os campos são deliberadamente flat (sem discriminated union por origem)
 * porque a UI é uma tabela única com colunas genéricas.
 *
 *   `titulo`       — identificador curto (numero/ticket/nome/tipo)
 *   `motivo`       — descrição humana pronta para exibir
 *   `status_origem`— valor bruto do status na fonte (debug/auditoria)
 *   `badge_status` — pré-computado para `<StatusBadge status={...} />`
 *   `criado_em`    — ISO timestamp para ordenação DESC (mais recente primeiro)
 *   `href`         — link para o detalhe da entidade de origem
 */
export interface PendenciaRow {
  id: string;
  origem_tipo: PendenciaOrigemTipo;
  titulo: string;
  motivo: string;
  status_origem: string;
  badge_status: StatusBadgeStatus;
  /** ISO timestamp (de `criado_em` ou `atualizado_em` da entidade fonte). */
  criado_em: string;
  /** Camho relativo para a página de detalhe da fonte. */
  href: string;
}

/**
 * Contagem por origem + total — alimenta os 5 KpiCards no topo da Tela 12.
 *
 * `total` é a soma das 5 origens; serve para o cabeçalho "X pendências no
 * momento" e para validar consistência nos testes.
 */
export interface PendenciaCounts {
  nfe: number;
  lote: number;
  pilha: number;
  ensaio: number;
  amarracao: number;
  amostragem: number;
  total: number;
}

/**
 * Rótulos pt-BR curtos para coluna "Origem" da DataTable + SegmentedControl.
 *
 * Mantidos como `Record<..., string>` (não `as const`) para coincidir com
 * a tipagem esperada pelo `<SegmentedControl>` (`label: string`).
 *
 * `amarracao` é o rótulo da 5ª origem (T-24.B): ensaio obrigatório faltante
 * em lote cadastrado. "Ensaio faltante" deixa claro que é diferente de
 * "Ensaio" (4ª origem = ensaio reprovado/repetir).
 */
export const PENDENCIA_ORIGEM_LABEL: Record<PendenciaOrigemTipo, string> = {
  nfe: "NF-e",
  lote: "Lote",
  pilha: "Pilha RAP",
  ensaio: "Ensaio",
  amarracao: "Ensaio faltante",
  amostragem: "Amostragem PCT",
};

/**
 * Opções do `<SegmentedControl>` de filtro de origem (acima da DataTable).
 *
 * "todas" é o default — mostra todas as rows consolidadas. As 5 opções
 * seguintes filtram por origem. Não há filtro composto (T-24 mantém simples;
 * futuro T-24.A pode adicionarsub-filtros por severidade).
 */
export type PendenciaFilterValue = "todas" | PendenciaOrigemTipo;

export const PENDENCIA_FILTER_OPTIONS: {
  value: PendenciaFilterValue;
  label: string;
}[] = [
  { value: "todas", label: "Todas" },
  { value: "nfe", label: "NF-e" },
  { value: "lote", label: "Lote" },
  { value: "pilha", label: "Pilha" },
  { value: "ensaio", label: "Ensaio" },
  { value: "amarracao", label: "Ensaio faltante" },
  { value: "amostragem", label: "Amostragem PCT" },
];

/** Typeguard — útil para validar query params futuros (T-24.A). */
export function isPendenciaOrigemTipo(
  v: string
): v is PendenciaOrigemTipo {
  return (
    v === "nfe" ||
    v === "lote" ||
    v === "pilha" ||
    v === "ensaio" ||
    v === "amarracao" ||
    v === "amostragem"
  );
}
