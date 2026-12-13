"use client";

/**
 * InlineEnsaioForm (T-16.y)
 *
 * Wrapper client fino em torno de `<EnsaioFormPanel>` para o cenário inline
 * no Detalhe do Lote (`/lotes/[id]?action=addEnsaio&...`). Responsabilidades:
 *
 *   1. Carrega `useRouter` de `next/navigation` — mantém o `LoteDetalhe`
 *      (Server Component) desacoplado de hooks de cliente e mantém o
 *      `EnsaioFormPanel` desacoplado de `next/navigation` (consumer
 *      canônico `/ensaios` não precisa de redirect).
 *   2. Pré-configura `lockRef=true` (referência travada ao lote da URL) +
 *      `lotes` sintético de 1 item + `defaultOpen=true` (form expanso ao
 *      desembarcar do deep-link T-24.B).
 *   3. Redireciona para `/ensaios/[ensaioId]` após insert com sucesso —
 *      aproveita o Detalhe do Ensaio entregue em T-27.
 *
 * Visual: o `EnsaioFormPanel` já inclui o banner "Ensaio vinculado a este
 * lote." quando `lockRef=true`, então nenhum cabeçalho extra é necessário.
 */

import { useRouter } from "next/navigation";
import { EnsaioFormPanel } from "@/app/(operacao)/ensaios/EnsaioFormPanel";
import type { EnsaioFormValues } from "@/lib/ensaio/schema";

export interface InlineEnsaioFormProps {
  /** Valores pré-preenchidos vindos do deep-link (familia/etapa/tipo/ref_*). */
  initialValues: Partial<EnsaioFormValues>;
  /** UUID do lote da URL — torna-se o `ref_id` travado do ensaio. */
  loteId: string;
  /** Ticket/nome do lote — torna-se o `ref_label` (exibido na DataTable). */
  loteTicket: string;
}

export function InlineEnsaioForm({
  initialValues,
  loteId,
  loteTicket,
}: InlineEnsaioFormProps) {
  const router = useRouter();

  return (
    <EnsaioFormPanel
      // Sintético: quando lockRef=true o select de lotes nem é renderizado.
      // O array existe apenas para satisfazer o tipo EnsaioSelectOption[].
      lotes={[{ id: loteId, nome: loteTicket }]}
      projetosDosagem={[]}
      defaultOpen={true}
      initialValues={initialValues}
      lockRef={true}
      onCreated={(ensaioId) => router.push(`/ensaios/${ensaioId}`)}
    />
  );
}
