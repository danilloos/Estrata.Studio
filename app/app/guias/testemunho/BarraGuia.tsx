"use client";

import Link from "next/link";
import { ImprimirIcon, VoltarIcon } from "@/components/icons/acao";

/** Barra da guia: não sai no papel. O botão abre a impressão do navegador, que também salva em PDF. */
export function BarraGuia({ voltar, rotuloVoltar = "Voltar ao envio", rotuloImprimir = "Imprimir guia" }: { voltar: string; rotuloVoltar?: string; rotuloImprimir?: string }) {
  return (
    <div className="nao-imprime mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center gap-3">
      <Link href={voltar} className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
        <VoltarIcon aria-hidden="true" />
        {rotuloVoltar}
      </Link>
      <button type="button" onClick={() => window.print()} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
        <ImprimirIcon aria-hidden="true" />
        {rotuloImprimir}
      </button>
      <p className="text-app-label text-lichen">Papel A4. Para guardar em PDF, escolha &quot;Salvar como PDF&quot; na impressão.</p>
    </div>
  );
}
