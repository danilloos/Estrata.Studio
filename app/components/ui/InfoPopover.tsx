"use client";

import { useState } from "react";
import clsx from "clsx";

/**
 * InfoPopover (T-91) — resumo curto + link de consulta externa (norma
 * ANP/DNIT). Mecânica de abertura por clique espelha `CalcPopover` (overlay
 * invisível fecha ao clicar fora, Escape fecha), mas o conteúdo é
 * descrição+link em vez de memória de cálculo — por isso um componente
 * dedicado em vez de forçar o formato de `CalcResultado` no `CalcPopover`.
 *
 * Usado nos catálogos canônicos de insumo: a ficha técnica/spec laboratorial
 * fica fora do banco canônico (território de ficha de ensaio, não de nome
 * padronizado) — aqui só um resumo + link pra quem quiser mais detalhe.
 */
export interface InfoPopoverProps {
  titulo: string;
  descricao: string | null;
  norma?: string | null;
  url?: string | null;
  className?: string;
}

export function InfoPopover({ titulo, descricao, norma, url, className }: InfoPopoverProps) {
  const [open, setOpen] = useState(false);
  if (!descricao && !norma && !url) return null;

  return (
    <span className={clsx("relative inline-flex", className)} data-info-popover>
      <button
        type="button"
        aria-label={`Mais informações sobre ${titulo}`}
        onClick={() => setOpen((v) => !v)}
        data-info-popover-trigger
        className={clsx(
          "inline-flex items-center justify-center flex-none select-none",
          "w-4 h-4 rounded-full",
          "bg-lichen text-parchment hover:bg-forest-ink transition-colors",
          "font-semibold text-[9px] leading-none"
        )}
      >
        i
      </button>

      {open && (
        <>
          <span
            className="fixed inset-0 z-70"
            onClick={() => setOpen(false)}
            aria-hidden
          />
          <span
            role="tooltip"
            data-info-popover-card
            className={clsx(
              "absolute left-0 top-[calc(100%+8px)] z-80",
              "min-w-[240px] max-w-[320px]",
              "bg-paper border border-data rounded-card p-3.5 elev-lattice",
              "text-app-body text-forest-ink"
            )}
          >
            <p className="font-display text-app-label font-semibold text-forest-ink mb-1">{titulo}</p>
            {descricao && <p className="text-lichen mb-2">{descricao}</p>}
            {norma && (
              <p className="text-app-label text-lichen mb-2">
                <span className="font-semibold">Norma:</span> {norma}
              </p>
            )}
            {url && (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="text-app-label font-semibold text-accent-700 hover:underline"
              >
                Consultar na ANP ↗
              </a>
            )}
          </span>
        </>
      )}
    </span>
  );
}
