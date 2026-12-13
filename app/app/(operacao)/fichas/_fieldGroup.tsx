"use client";

import { FieldGroup as FieldGroupBase } from "@/components/ui/FieldGroup";

/**
 * Shim fino da família `/fichas` (dedup 2026-09-22, resíduo spawnado pelo
 * T-53 — ver o histórico no `components/ui/FieldGroup.tsx`): o componente
 * real agora vive lá. Extraído a arquivo próprio no T-53 fatia 7 porque
 * `FichaResultado` e outros componentes da ficha precisam dele;
 * deixá-lo em qualquer um dos dois criaria import circular.
 *
 * A única diferença local é o rótulo em `text-app-label` (12px) — herdado
 * da cópia original desta pasta — por isso o `size="md"` fixo.
 * Importadores não mudam.
 */
export function FieldGroup(
  props: Omit<Parameters<typeof FieldGroupBase>[0], "size">
) {
  return <FieldGroupBase {...props} size="md" />;
}
