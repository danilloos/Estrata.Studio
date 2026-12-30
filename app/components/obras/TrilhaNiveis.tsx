"use client";

import { SetaIcon } from "@/components/icons/sinais";
import type { EstadoNivel } from "@/lib/domain/obra/hierarquia";
import type { ItemTrilha } from "./niveis_itens";

export interface TrilhaNiveisProps {
  itens: ItemTrilha[];
  onIr: (alvo: EstadoNivel) => void;
}

const BOTAO =
  "inline-flex min-h-[44px] items-center rounded-input px-2 text-[13px] text-forest-ink underline " +
  "transition-colors duration-state ease-lattice motion-reduce:transition-none hover:bg-accent-50 active:scale-[0.97]";
const TEXTO = "inline-flex min-h-[44px] items-center px-2 text-[13px]";

/** Trilha de níveis (T-281, desenho §5.3): cada ancestral volta um nível; o último é o atual. */
export function TrilhaNiveis({ itens, onIr }: TrilhaNiveisProps) {
  if (itens.length === 0) return null;
  const ultimo = itens.length - 1;
  return (
    <nav aria-label="Níveis da escolha" className="overflow-x-auto">
      <ol className="m-0 flex list-none items-center gap-0.5 whitespace-nowrap p-0">
        {itens.map((item, n) => (
          <li key={item.chave} className="flex shrink-0 items-center gap-0.5">
            {n > 0 && <SetaIcon className="flex-none text-lichen" />}
            {item.ir ? (
              <button type="button" className={BOTAO} onClick={() => onIr(item.ir as EstadoNivel)}>{item.rotulo}</button>
            ) : (
              <span aria-current={n === ultimo ? "page" : undefined}
                className={`${TEXTO} ${n === ultimo ? "font-semibold text-forest-ink" : "text-lichen"}`}>
                {item.rotulo}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
