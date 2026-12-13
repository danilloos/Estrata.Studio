"use client";

import { useRef, useState } from "react";
import { ERRO_PNG, exportarPng, exportarSvg } from "../exportar";
import { PerfilLongitudinal, type PerfilLongitudinalProps } from "./PerfilLongitudinal";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { CamadaAjusteForm, camadasDoPerfil, type ResultadoAjuste } from "./CamadaEditor";

/**
 * Quadro do perfil longitudinal: exportação SVG/PNG (como no perfil
 * individual, §Sondagens §5) + o desenho + a tabela de correlação, que é o
 * equivalente tabular do gráfico (DS §9.5) e o caminho de ajuste sem apontar
 * formas no SVG.
 */

export function PerfilTela(props: Omit<PerfilLongitudinalProps, "svgRef">) {
  const ref = useRef<SVGSVGElement>(null);
  const podeEscrever = usePodeEscrever();
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const [resultadoTabela, setResultadoTabela] = useState<ResultadoAjuste | null>(null);
  const base = `perfil-${(props.rodovia ?? "trecho").replace(/[^\w.\-]/g, "_")}`;
  const camadas = Array.from(camadasDoPerfil(props.perfil.furos, props.detalhes ?? {}).values());

  function baixarSvg() {
    if (!ref.current) return;
    setErro(null);
    exportarSvg(ref.current, base);
  }

  function baixarPng() {
    if (!ref.current) return;
    setErro(null);
    setGerando(true);
    exportarPng(ref.current, base)
      .catch(() => setErro(ERRO_PNG))
      .finally(() => setGerando(false));
  }

  return (
    <div className="space-y-5">
      <section aria-labelledby="perfil-long-titulo" className="rounded-card bg-paper elev-lattice p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="perfil-long-titulo" className="font-display text-app-h2 text-forest-ink">
            Seção geológica
          </h2>
          <div className="flex items-center gap-2">
            <span className="text-app-label text-lichen">Exportar</span>
            <button type="button" onClick={baixarSvg} className="btn btn-outline btn-sm min-h-[44px]">
              SVG
            </button>
            <button
              type="button"
              onClick={baixarPng}
              disabled={gerando}
              aria-busy={gerando}
              className="btn btn-outline btn-sm min-h-[44px] disabled:opacity-50"
            >
              {gerando ? "Gerando…" : "PNG"}
            </button>
          </div>
        </div>
        {erro && (
          <p role="alert" className="text-app-body text-status-block-text">
            {erro}
          </p>
        )}
        <p className="text-app-label text-lichen">
          Passe o mouse num furo para ver o perfil individual; clique para abrir. Clique numa camada (ou Tab + Enter) para
          corrigir a unidade ou marcar lente.
        </p>
        <PerfilLongitudinal {...props} svgRef={ref} />
      </section>

      {podeEscrever && camadas.length > 0 && (
        <section aria-labelledby="perfil-correlacao" className="rounded-card bg-paper elev-lattice p-4">
          <details>
            <summary className="cursor-pointer min-h-[44px] flex items-center gap-2">
              <h2 id="perfil-correlacao" className="font-display text-app-card text-forest-ink">
                Correlação por camada
              </h2>
              <span className="text-app-label text-lichen">
                <span className="font-mono tnum">{camadas.length}</span> camadas em{" "}
                <span className="font-mono tnum">{props.perfil.furos.length}</span> furos · mesma edição do clique no desenho
              </span>
            </summary>
            <div className="mt-3">
              <CamadaAjusteForm
                camadas={camadas}
                unidades={props.unidades}
                resultado={resultadoTabela}
                onResultado={setResultadoTabela}
                legenda="Camadas de todos os furos do perfil, com unidade geotécnica e lente"
              />
            </div>
          </details>
        </section>
      )}
    </div>
  );
}
