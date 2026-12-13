"use client";

import { useId, useState, type ReactNode } from "react";
import { IconeObra } from "./IconeObra";

export const ROTULO_FILTRO = "block text-[11.5px] font-semibold text-lichen mb-1";

export interface SecaoFiltroProps {
  titulo: string;
  abertaInicial?: boolean;
  children: ReactNode;
}

/** Bloco recolhível do painel de filtros. Fechado = `inert` e fora da árvore de acessibilidade. */
export function SecaoFiltro({ titulo, abertaInicial = true, children }: SecaoFiltroProps) {
  const [aberta, setAberta] = useState(abertaInicial);
  const id = useId();
  return (
    <section className="border-t border-data pt-2">
      <button type="button" aria-expanded={aberta} aria-controls={id} onClick={() => setAberta((v) => !v)}
        className="flex w-full min-h-[44px] items-center justify-between text-[13px] font-semibold text-forest-ink">
        {titulo}
        <span aria-hidden="true"
          className={`h-2 w-2 border-b-2 border-r-2 border-current transition-transform duration-state ease-lattice motion-reduce:transition-none ${aberta ? "rotate-45" : "-rotate-45"}`} />
      </button>
      <div id={id} aria-hidden={!aberta} ref={(el) => { el?.toggleAttribute("inert", !aberta); }}
        className={`grid transition-[grid-template-rows] duration-panel ease-lattice motion-reduce:transition-none ${aberta ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="flex min-h-0 flex-col gap-4 overflow-hidden">{children}</div>
      </div>
    </section>
  );
}

export interface OpcaoMarcar { valor: string; rotulo: string; icone?: string }

export interface ListaMarcarProps {
  legenda: string;
  opcoes: OpcaoMarcar[];
  marcados: string[];
  onChange: (marcados: string[]) => void;
}

/** Grupo de checkboxes; nenhum marcado = sem restrição. A ordem do resultado segue a das opções. */
export function ListaMarcar({ legenda, opcoes, marcados, onChange }: ListaMarcarProps) {
  function alternar(v: string) {
    const novo = marcados.includes(v) ? marcados.filter((x) => x !== v) : [...marcados, v];
    onChange(opcoes.map((o) => o.valor).filter((x) => novo.includes(x)));
  }
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className={ROTULO_FILTRO}>{legenda}</legend>
      <div className="flex flex-col">
        {opcoes.map((o) => (
          <label key={o.valor} className="flex min-h-[44px] cursor-pointer items-center gap-2 text-[13px] text-forest-ink">
            <input type="checkbox" checked={marcados.includes(o.valor)} onChange={() => alternar(o.valor)} />
            {o.icone && <IconeObra chave={o.icone} size={16} className="shrink-0 text-lichen" />}
            {o.rotulo}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
