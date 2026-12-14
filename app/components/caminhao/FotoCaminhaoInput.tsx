"use client";

import { useEffect, useState } from "react";
import { ANGULO_LABEL, type AnguloFoto } from "@/lib/caminhao/status";

/**
 * Uma foto obrigatória do caminhão (T-250 fatia 2): botão grande (≥ 56 px)
 * que abre a câmera traseira do celular, com prévia da foto escolhida.
 */
export interface FotoCaminhaoInputProps {
  angulo: AnguloFoto;
  file: File | null;
  onChange: (file: File | null) => void;
  disabled?: boolean;
}

export function FotoCaminhaoInput({ angulo, file, onChange, disabled }: FotoCaminhaoInputProps) {
  const [previa, setPrevia] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setPrevia(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const rotulo = ANGULO_LABEL[angulo];
  return (
    <div className="flex flex-col gap-2">
      <label
        htmlFor={`caminhao-foto-${angulo}`}
        className="flex items-center justify-center min-h-[56px] px-4 border border-dashed border-subtle rounded-md text-app-body font-semibold text-forest-ink cursor-pointer hover:bg-paper"
      >
        {file ? `Trocar foto ${rotulo.toLowerCase()}` : `Foto ${rotulo.toLowerCase()} *`}
      </label>
      <input
        id={`caminhao-foto-${angulo}`}
        data-testid={`caminhao-foto-${angulo}`}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
      />
      {previa && (
        // Prévia local (blob:) — next/image não serve para URL de objeto.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={previa} alt={`Prévia da foto ${rotulo.toLowerCase()}`} className="w-full max-h-40 object-cover rounded-md" />
      )}
    </div>
  );
}
