"use client";

import type { ReactNode } from "react";

/**
 * FieldGroup — rótulo + campo + mensagem de erro do formulário.
 *
 * Dedup (2026-09-22, resíduo spawnado pelo T-53): havia 7 cópias locais
 * idênticas a menos da classe do label — 5 usavam `text-label-xs` (10.5px,
 * densidade dos painéis operacionais) e 2 usavam `text-app-label` (12px,
 * família `/fichas` + `TrechoFields`). A divergência é de copy-paste,
 * não uma escolha documentada — mas uniformizá-la naquele momento mudaria
 * telas sem pedido, então ela sobreviveu como a prop `size`.
 *
 * T-171 (2026-09-26) traz a decisão que faltava, e ela **não** é nenhum dos
 * dois valores: o Design System (`DESIGN.md`,
 * telas do laboratório, regra `.form-label`, consistente nas 7 telas com
 * formulário) especifica `600 11px/1.2 uppercase` — ou seja `text-label-sm`.
 * O default `sm` passa a ser esse; `md` (12px) fica só nos 2 callers que já
 * o fixavam (`fichas/_fieldGroup` e o wrapper do `TrechoFields`), por opção
 * explícita do usuário de limitar o alcance visual desta fatia. Esses dois
 * seguem fora do DS de propósito — não reabrir como drift.
 *
 * Desvio conhecido e preservado: o DS pede `letter-spacing:.04em` e aqui é
 * `tracking-[0.06em]`. Alinhar tracking é decisão de DS, não de dedup.
 *
 * Divergência deliberadamente mantida no ar: erro sempre em
 * `text-app-label text-status-block-dot` em TODAS as cópias originais.
 */
export type FieldGroupProps = {
  label: ReactNode;
  error?: string;
  htmlFor: string;
  children: ReactNode;
  /**
   * Tamanho do rótulo: `sm` = `text-label-sm` (11px — valor do DS
   * `.form-label`, default) · `md` = `text-app-label` (12px — só
   * `/fichas` e `TrechoFields`, acima do DS por decisão registrada).
   */
  size?: "sm" | "md";
} & { "data-testid"?: string };

export function FieldGroup({
  label,
  error,
  htmlFor,
  children,
  size = "sm",
  ...rest
}: FieldGroupProps) {
  return (
    <div {...rest}>
      <label
        htmlFor={htmlFor}
        className={`block ${
          size === "md" ? "text-app-label" : "text-label-sm"
        } uppercase tracking-[0.06em] font-semibold text-lichen mb-1.5`}
      >
        {label}
      </label>
      {children}
      {error && (
        <p
          role="alert"
          className="mt-1 text-app-label text-status-block-dot"
          data-error-for={htmlFor}
        >
          {error}
        </p>
      )}
    </div>
  );
}
