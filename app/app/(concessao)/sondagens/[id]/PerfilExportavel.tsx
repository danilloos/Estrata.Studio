"use client";

import { useRef, useState } from "react";
import { PerfilIndividual, type PerfilIndividualProps } from "@/components/sondagem/PerfilIndividual";
import { ERRO_PNG, exportarPng, exportarSvg } from "@/app/(operacao)/sondagens/exportar";

/**
 * Perfil individual com rolagem própria e exportação SVG/PNG no cliente
 * (SPECS §Sondagens §5). O arquivo exportado tem a altura inteira do furo;
 * a tela rola dentro do quadro.
 */

export function PerfilExportavel(props: Omit<PerfilIndividualProps, "svgRef" | "compacto">) {
  const ref = useRef<SVGSVGElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const base = `${props.sondagem.codigo.replace(/[^\w.\-]/g, "_")}-perfil`;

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
    <section aria-labelledby="perfil-titulo" className="rounded-card bg-paper elev-lattice p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="perfil-titulo" className="font-display text-app-h2 text-forest-ink">
          Perfil individual
        </h2>
        <div className="flex items-center gap-2">
          <span className="text-app-label text-lichen">Exportar</span>
          <button type="button" onClick={baixarSvg} className="btn btn-outline btn-sm min-h-[44px]">
            SVG
          </button>
          <button type="button" onClick={baixarPng} disabled={gerando} aria-busy={gerando} className="btn btn-outline btn-sm min-h-[44px] disabled:opacity-50">
            {gerando ? "Gerando…" : "PNG"}
          </button>
        </div>
      </div>
      {erro && (
        <p role="alert" className="text-app-body text-status-block-text">
          {erro}
        </p>
      )}
      <div
        className="max-h-[75vh] overflow-auto rounded-input border border-data bg-white"
        tabIndex={0}
        aria-label="Perfil do furo (role para ver o furo inteiro)"
      >
        <PerfilIndividual {...props} svgRef={ref} />
      </div>
    </section>
  );
}
