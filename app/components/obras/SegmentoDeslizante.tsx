"use client";

import type { KeyboardEvent, ReactNode } from "react";

export interface OpcaoSegmento<T extends string> {
  valor: T;
  rotulo: string;
  /** Texto mostrado abaixo de 640 px; o nome acessível continua sendo `rotulo`. */
  rotuloCurto?: string;
  icone?: ReactNode;
}

export interface SegmentoDeslizanteProps<T extends string> {
  /** Nome acessível do grupo. */
  rotulo: string;
  opcoes: readonly [OpcaoSegmento<T>, OpcaoSegmento<T>];
  valor: T;
  onChange: (valor: T) => void;
  /** `radio`: escolha exclusiva (radiogroup). `alternar`: botões com `aria-pressed`. */
  semantica?: "radio" | "alternar";
  /** 28 px de altura visual; a área de toque continua com 44 px. */
  compacto?: boolean;
}

const BOTAO =
  "relative z-[1] flex items-center justify-center gap-1.5 rounded-full px-3 font-medium whitespace-nowrap " +
  "transition-colors duration-panel ease-lattice motion-reduce:transition-none active:scale-[0.97]";
const ALTO = "min-h-[44px] text-[13px]";
const COMPACTO = "h-7 text-[12px] before:absolute before:inset-x-0 before:-inset-y-2 before:content-['']";

/**
 * Controle de duas opções com indicador que desliza até a opção ativa
 * (T-216, SPECS §Home-Obras §16.4). O indicador anima só `transform`.
 */
export function SegmentoDeslizante<T extends string>({
  rotulo, opcoes, valor, onChange, semantica = "radio", compacto = false,
}: SegmentoDeslizanteProps<T>) {
  const radio = semantica === "radio";
  const segundoAtivo = opcoes[1].valor === valor;

  function aoTeclar(e: KeyboardEvent<HTMLDivElement>) {
    if (!radio || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const outra = segundoAtivo ? opcoes[0] : opcoes[1];
    onChange(outra.valor);
    e.currentTarget.querySelector<HTMLElement>(`[data-valor="${outra.valor}"]`)?.focus();
  }

  return (
    <div role={radio ? "radiogroup" : "group"} aria-label={rotulo} onKeyDown={aoTeclar}
      className="pointer-events-auto relative inline-grid grid-cols-2 rounded-full border border-data bg-paper/95 p-0.5 shadow-sm">
      <span aria-hidden="true" data-testid="segmento-indicador"
        className={`pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-forest-ink transition-transform duration-panel ease-lattice motion-reduce:transition-none ${segundoAtivo ? "translate-x-full" : "translate-x-0"}`} />
      {opcoes.map((o) => {
        const ativo = o.valor === valor;
        return (
          <button key={o.valor} type="button" data-valor={o.valor} aria-label={o.rotulo}
            {...(radio
              ? { role: "radio", "aria-checked": ativo, tabIndex: ativo ? 0 : -1 }
              : { "aria-pressed": ativo })}
            onClick={() => { if (!ativo) onChange(o.valor); }}
            className={`${BOTAO} ${compacto ? COMPACTO : ALTO} ${ativo ? "text-parchment" : "text-forest-ink"}`}>
            {o.icone}
            {o.rotuloCurto ? (
              <>
                <span className="sm:hidden">{o.rotuloCurto}</span>
                <span className="hidden sm:inline">{o.rotulo}</span>
              </>
            ) : o.rotulo}
          </button>
        );
      })}
    </div>
  );
}
