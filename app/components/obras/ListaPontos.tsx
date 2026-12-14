"use client";

import Link from "next/link";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatKm } from "@/lib/trecho/format";
import {
  CAMADAS, CAMADA_ICONE, CAMADA_LABEL, acaoAbrir, type AcaoAbrir, type PontoMaterial,
} from "@/lib/domain/obra/pontos";
import type { EstadoPontos } from "./ControleVista";
import { IconeObra } from "./IconeObra";
import { COR_CAMADA } from "./mapa_icones";

export interface ListaPontosProps {
  pontos: PontoMaterial[];
  total: number;
  estado: EstadoPontos;
  destacado: string | null;
  onDestacar: (id: string | null) => void;
  obraAtiva: { id: string; projeto_id: string } | null;
  onAbrir: (a: AcaoAbrir) => void;
  onLimpar: () => void;
  onRecarregar: () => void;
  onVerObras: () => void;
}

const BOTAO = "min-h-[44px] px-3 border border-data rounded-lg text-[13px] text-forest-ink hover:bg-accent-50 inline-flex items-center";

function Acao({ acao, onAbrir }: { acao: AcaoAbrir; onAbrir: (a: AcaoAbrir) => void }) {
  if (acao.tipo === "link") return <Link href={acao.href} className={BOTAO}>{acao.rotulo ?? "Abrir"}</Link>;
  if (acao.tipo === "entrar") {
    return <button type="button" className={BOTAO} onClick={() => onAbrir(acao)}>Entrar na obra e abrir</button>;
  }
  return <span className="text-[11.5px] text-lichen">Escolha uma obra para abrir</span>;
}

function Item({ p, destacado, onDestacar, obraAtiva, onAbrir }: { p: PontoMaterial } & Pick<ListaPontosProps, "destacado" | "onDestacar" | "obraAtiva" | "onAbrir">) {
  const local = [p.rodovia, p.km !== null ? `km ${formatKm(p.km)}` : null].filter(Boolean).join(" · ");
  return (
    <li data-destacada={destacado === p.id ? "true" : undefined}
      onMouseEnter={() => onDestacar(p.id)} onMouseLeave={() => onDestacar(null)}
      onFocus={() => onDestacar(p.id)} onBlur={() => onDestacar(null)}
      className="flex items-center gap-3 px-3.5 py-3 border border-data rounded-lg transition-colors duration-state ease-lattice motion-reduce:transition-none data-[destacada=true]:border-forest-ink data-[destacada=true]:bg-accent-50">
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <span className="text-[13.5px] font-semibold text-forest-ink wrap-break-word">{p.titulo}</span>
        {p.codigo && p.codigo !== p.titulo && <span className="text-[11.5px] text-lichen">{p.codigo}</span>}
        {p.detalhe && <span className="text-[11.5px] text-lichen wrap-break-word">{p.detalhe}</span>}
        {local && <span className="text-[11.5px] text-lichen">{local}</span>}
        {p.coord === null && <span className="text-[11.5px] text-lichen">sem localização</span>}
      </div>
      <Acao acao={acaoAbrir(p, obraAtiva)} onAbrir={onAbrir} />
    </li>
  );
}

/** Lista dos furos, jazidas, pedreiras e usinas filtrados, agrupada por camada. */
export function ListaPontos(props: ListaPontosProps) {
  const { pontos, total, estado, onLimpar, onRecarregar } = props;
  return (
    <section aria-label="Pontos" aria-busy={estado === "carregando"}>
      <h2 className="text-[13px] font-bold text-forest-ink mb-2.5">{`${pontos.length} de ${total} pontos`}</h2>
      {estado === "carregando" && (
        <div className="flex flex-col gap-2.5">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      )}
      {estado === "erro" && (
        <div role="alert" className="text-[12.5px] text-forest-ink">
          <p className="mb-2">Não foi possível carregar os pontos.</p>
          <button type="button" className={BOTAO} onClick={onRecarregar}>Tentar novamente</button>
        </div>
      )}
      {estado === "pronto" && pontos.length === 0 && (
        <div className="text-[12.5px] text-lichen">
          <p className="mb-2">Nenhum ponto com esses filtros</p>
          <button type="button" className={BOTAO} onClick={onLimpar}>Limpar filtros</button>
        </div>
      )}
      {estado === "pronto" && CAMADAS.map((c) => {
        const daCamada = pontos.filter((p) => p.camada === c);
        if (daCamada.length === 0) return null;
        return (
          <div key={c} className="mb-4">
            <h3 className="mb-2 flex items-center gap-2 text-[12.5px] font-semibold text-forest-ink">
              <span className="inline-grid h-6 w-6 place-items-center rounded-full text-white" style={{ backgroundColor: COR_CAMADA[c] }} aria-hidden="true">
                <IconeObra chave={CAMADA_ICONE[c]} size={14} />
              </span>
              {`${CAMADA_LABEL[c]} (${daCamada.length})`}
            </h3>
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {daCamada.map((p) => <Item key={p.id} p={p} {...props} />)}
            </ul>
          </div>
        );
      })}
    </section>
  );
}
