"use client";

/**
 * FillModeSelector — toggle Copy/Series para drag-fill (T-40.B Phase 2b).
 *
 * Wrapper fino sobre `SegmentedControl` com as 2 opções canônicas do tipo
 * `FillPattern` ("copy" · "series"). Evita espalhar literais pelas UIs e
 * concentra rótulos pt-BR.
 *
 * **Por que 2 estados (sem "Auto"):** manter 1:1 com `FillPattern` evita
 * estados inválidos e simplifica o hook `useFillHandle`. "Auto" seria
 * inferência mágica (series só faz sentido para números) — preferimos ser
 * explícito, e o caller pode defaultar para "copy" e deixar o usuário
 * trocar para "series" quando aplicável.
 *
 * Spec referência: SPECS-Pavicycle.studio.md §M5-Fichas §6.5.3 Princípio 9.
 *
 * **T-40.B Phase 2b (2026-08-04).**
 */

import { SegmentedControl } from "@/components/ui/SegmentedControl";
import type { FillPattern } from "@/lib/hooks/useFillHandle";

export interface FillModeSelectorProps {
  value: FillPattern;
  onChange: (pattern: FillPattern) => void;
  /** Desabilita todo o controle (default: false). */
  disabled?: boolean;
  className?: string;
}

const OPTIONS = [
  { value: "copy" as FillPattern, label: "Copiar" },
  { value: "series" as FillPattern, label: "Série" },
];

export function FillModeSelector({
  value,
  onChange,
  disabled = false,
  className,
}: FillModeSelectorProps) {
  return (
    <SegmentedControl
      options={
        disabled
          ? OPTIONS.map((o) => ({ ...o, disabled: true }))
          : OPTIONS
      }
      value={value}
      onChange={onChange}
      ariaLabel="Padrão do fill handle"
      className={className}
    />
  );
}
