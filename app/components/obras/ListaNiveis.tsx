"use client";

import { IconeUi } from "./IconeUi";
import type { ItemNivel } from "./niveis_itens";

export interface ListaNiveisProps {
  /** Texto do cabeçalho; recebe o foco depois de uma troca de nível. */
  titulo: string;
  itens: ItemNivel[];
  onEscolher: (chave: string) => void;
  /** Texto quando não há item ou todos estão desabilitados pelos filtros; vem com "Limpar filtros". */
  vazio: string;
  onLimpar: () => void;
}

const ITEM =
  "relative flex w-full min-h-[44px] items-center gap-3 rounded-lg border border-data px-3.5 py-3 text-left " +
  "transition-colors duration-state ease-lattice motion-reduce:transition-none " +
  "enabled:hover:border-forest-ink enabled:hover:bg-accent-50 enabled:active:scale-[0.99] disabled:opacity-60";

/** Lista de concessões, lotes ou trechos homogêneos (T-281, desenho §5.5). Todo item é um botão. */
export function ListaNiveis({ titulo, itens, onEscolher, vazio, onLimpar }: ListaNiveisProps) {
  return (
    <section aria-label={titulo}>
      <h2 tabIndex={-1} className="mb-2.5 text-[13px] font-bold text-forest-ink">{titulo}</h2>
      {itens.every((i) => i.desabilitado) && (
        <div className="mb-3 text-[12.5px] text-lichen">
          <p className="mb-2">{vazio}</p>
          <button type="button" onClick={onLimpar}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-data px-3 text-forest-ink transition-colors duration-state ease-lattice motion-reduce:transition-none hover:bg-accent-50 active:scale-[0.97]">
            <IconeUi nome="limpar" />
            Limpar filtros
          </button>
        </div>
      )}
      {itens.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {itens.map((i) => (
            <li key={i.chave}>
              <button type="button" disabled={i.desabilitado} onClick={() => onEscolher(i.chave)} className={ITEM}>
                {i.cor && <span aria-hidden="true" className="inline-block h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: i.cor }} />}
                <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
                  <span className="wrap-break-word text-[13.5px] font-semibold text-forest-ink">{i.titulo}</span>
                  {i.descricao && <span className="wrap-break-word text-[11.5px] text-lichen">{i.descricao}</span>}
                  <span className="text-[11.5px] text-lichen">{i.resumo}</span>
                </span>
                {!i.desabilitado && <IconeUi nome="seta" className="shrink-0 text-accent-300" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
