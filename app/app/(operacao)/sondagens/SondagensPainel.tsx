"use client";

import { useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import type { SondagemListRow } from "@/lib/sondagem/schema";
import type { PontoColetaMapa } from "@/lib/jazida/schema";
import { SondagemListagem } from "./SondagemListagem";
import type { LinhasDaMalha } from "./malha";

/**
 * Mapa + lista com seleção compartilhada (SPECS §Sondagens §7): Shift+clique
 * no mapa ou a caixa na lista escolhem os furos do perfil longitudinal.
 * Layout: mapa 60 % à esquerda, lista à direita; abaixo de 1024 px, mapa em cima.
 */

// maplibre só no browser (WebGL + worker).
const SondagensMapa = dynamic(() => import("./SondagensMapa").then((m) => m.SondagensMapa), {
  ssr: false,
  loading: () => <div className="h-[520px] rounded-card bg-forest-ink/[0.04]" aria-hidden />,
});

const MIN_FUROS_PERFIL = 2;

export interface SondagensPainelProps {
  sondagens: SondagemListRow[];
  pontos: PontoColetaMapa[];
  /** Eixo da malha (linhas por rodovia); vazio quando a concessão não tem malha. */
  malha?: LinhasDaMalha;
}

export function SondagensPainel({ sondagens, pontos, malha }: SondagensPainelProps) {
  const [destaqueId, setDestaqueId] = useState<string | null>(null);
  const [selecionados, setSelecionados] = useState<ReadonlySet<string>>(new Set());
  // Filtro novo troca a lista: a seleção é podada aos furos visíveis (ajuste
  // durante o render, padrão React para estado derivado de prop).
  const [listaAnterior, setListaAnterior] = useState(sondagens);
  if (sondagens !== listaAnterior) {
    setListaAnterior(sondagens);
    const visiveis = new Set(sondagens.map((s) => s.id));
    const podada = new Set(Array.from(selecionados).filter((id) => visiveis.has(id)));
    if (podada.size !== selecionados.size) setSelecionados(podada);
  }

  const alternar = (id: string) =>
    setSelecionados((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id);
      else novo.add(id);
      return novo;
    });

  // Só furo com km entra no perfil (fora da malha não tem posição longitudinal).
  const marcados = sondagens.filter((s) => selecionados.has(s.id));
  const comKm = marcados.filter((s) => s.km !== null);
  const semKm = marcados.length - comKm.length;
  const podePerfil = comKm.length >= MIN_FUROS_PERFIL;
  const rotuloPerfil = `Perfil longitudinal (${comKm.length})`;

  return (
    <section className="space-y-3" aria-label="Acervo de sondagens">
      <div className="flex flex-wrap items-center gap-3 min-h-[44px]">
        <p className="text-app-label text-lichen">
          <span className="font-mono tnum text-forest-ink">{sondagens.length}</span>{" "}
          {sondagens.length === 1 ? "furo" : "furos"} · selecione no mapa com Shift+clique ou na lista.
          {semKm > 0 && ` ${semKm} selecionado${semKm === 1 ? "" : "s"} fora da malha não entra${semKm === 1 ? "" : "m"} no perfil.`}
        </p>
        <div className="ml-auto flex items-center gap-2">
          {marcados.length > 0 && (
            <button type="button" onClick={() => setSelecionados(new Set())} className="btn btn-outline btn-sm min-h-[44px]">
              Limpar seleção
            </button>
          )}
          {podePerfil ? (
            <Link
              href={`/sondagens/perfil?ids=${comKm.map((s) => s.id).join(",")}`}
              className="btn btn-fill btn-sm min-h-[44px] inline-flex items-center"
            >
              {rotuloPerfil}
            </Link>
          ) : (
            <button
              type="button"
              disabled
              title="Selecione ao menos 2 furos com km"
              className="btn btn-fill btn-sm min-h-[44px] opacity-50 cursor-not-allowed"
            >
              {rotuloPerfil}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-4 items-start">
        <SondagensMapa sondagens={sondagens} pontos={pontos} malha={malha} selecionados={selecionados} onAlternar={alternar} destaqueId={destaqueId} />
        <div className="lg:max-h-[520px] lg:overflow-y-auto">
          <SondagemListagem rows={sondagens} selecionados={selecionados} onAlternar={alternar} onDestacar={setDestaqueId} />
        </div>
      </div>
    </section>
  );
}
