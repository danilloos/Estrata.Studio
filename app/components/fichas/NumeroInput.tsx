"use client";

import { forwardRef, useState, type InputHTMLAttributes } from "react";
import { formatNumeroPtBr, parseNumeroPtBr } from "@/lib/form/parse-form-value";

type Props = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "value" | "onChange" | "type" | "inputMode"
> & {
  value: number | null | undefined;
  /** Chamado só com valor válido (`null` = célula apagada). */
  onValor: (valor: number | null) => void;
  /**
   * Casas para EXIBIR o valor (T-248): usado nos campos travados, cujo valor vem de outro módulo com
   * precisão cheia (ex.: 1,859587559942536). Só vale enquanto não há rascunho; quem edita vê o valor inteiro.
   */
  casas?: number;
};

/**
 * Campo numérico pt-BR das fichas (T-197).
 *
 * Texto + `inputMode="decimal"` em vez de `type="number"`: no navegador em
 * pt-BR o `type="number"` transformava "1.234,5" em 1,2345. E guarda o que
 * está sendo digitado num rascunho — o input controlado direto pelo número
 * reescrevia "3," como "3" a cada tecla e o decimal se perdia.
 *
 * Texto inválido não chega ao pai: o valor anterior fica, o campo é marcado
 * (`aria-invalid`) e o texto permanece para o usuário corrigir.
 */
export const NumeroInput = forwardRef<HTMLInputElement, Props>(function NumeroInput(
  { value, onValor, onBlur, casas, ...rest },
  ref
) {
  const [rascunho, setRascunho] = useState<string | null>(null);
  const invalido = rascunho !== null && Number.isNaN(parseNumeroPtBr(rascunho));
  const exibido =
    rascunho ??
    (value === null || value === undefined
      ? ""
      : casas !== undefined && Number.isFinite(value)
        ? value.toFixed(casas).replace(".", ",")
        : formatNumeroPtBr(value));

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="decimal"
      value={exibido}
      aria-invalid={invalido || undefined}
      title={invalido ? "Número inválido. Use vírgula para decimais, ex.: 1234,5" : rest.title}
      onChange={(e) => {
        const texto = e.target.value;
        setRascunho(texto);
        const n = parseNumeroPtBr(texto);
        if (n === null || !Number.isNaN(n)) onValor(n);
      }}
      onBlur={(e) => {
        if (!invalido) setRascunho(null);
        onBlur?.(e);
      }}
    />
  );
});
