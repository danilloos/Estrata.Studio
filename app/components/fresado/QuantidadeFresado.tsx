"use client";

import type { InputHTMLAttributes, Ref } from "react";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { inputCls } from "@/components/ui/inputCls";
import { MEDIDA_INFO, type Medida } from "@/lib/fresado/medida";

/** Escolha de como o fresado foi medido e o campo da quantidade, com a unidade da escolha. */
export function QuantidadeFresado({
  id,
  medidas,
  medida,
  onMedida,
  input,
  erro,
}: {
  id: string;
  medidas: readonly Medida[];
  medida: Medida;
  onMedida: (m: Medida) => void;
  input: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> };
  erro?: string;
}) {
  const info = MEDIDA_INFO[medida];
  return (
    <div className="space-y-3" data-testid={`${id}-quantidade`}>
      <div>
        <span className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">Como foi medido *</span>
        <SegmentedControl
          options={medidas.map((m) => ({ value: m, label: MEDIDA_INFO[m].opcao }))}
          value={medida}
          onChange={onMedida}
          ariaLabel="Como foi medido"
        />
      </div>
      <div className="max-w-xs">
        <label htmlFor={`${id}-quantidade-campo`} className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
          {info.campo}
        </label>
        <input
          id={`${id}-quantidade-campo`}
          type="number"
          step="any"
          inputMode="decimal"
          className={inputCls(!!erro)}
          aria-describedby={`${id}-quantidade-dica`}
          data-testid={`${id}-input-quantidade`}
          {...input}
        />
        <p id={`${id}-quantidade-dica`} className="text-app-label text-lichen mt-1">
          {info.dica}
        </p>
        {erro && <p className="text-app-label text-status-block-text mt-1">{erro}</p>}
      </div>
    </div>
  );
}
