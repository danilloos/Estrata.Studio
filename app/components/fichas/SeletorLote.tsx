"use client";

import { inputClsPaper } from "@/components/ui/inputCls";

export interface LoteOpcao {
  id: string;
  rotulo: string;
}

interface SeletorLoteProps {
  id?: string;
  value: string;
  onChange: (loteId: string) => void;
  opcoes: readonly LoteOpcao[];
  disabled?: boolean;
}

/** Seletor "Lote de usinagem" das fichas FE20/FE22 (T-227 S4.8, DECISÃO-66). */
export function SeletorLote({ id = "lote_usinagem_id", value, onChange, opcoes, disabled = false }: SeletorLoteProps) {
  return (
    <select
      id={id}
      data-testid="ficha-lote-seletor"
      aria-label="Lote de usinagem"
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className={inputClsPaper(false)}
    >
      <option value="">Sem lote</option>
      {opcoes.map((o) => (
        <option key={o.id} value={o.id}>
          {o.rotulo}
        </option>
      ))}
    </select>
  );
}
