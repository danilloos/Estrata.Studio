"use client";

import Link from "next/link";
import { ImprimirIcon, VoltarIcon } from "@/components/icons/acao";

/** Barra da página de impressão: não sai no papel (`nao-imprime`). O botão abre a impressão do navegador. */
export function BarraImpressao({ total, voltar }: { total: number; voltar: string }) {
  return (
    <div className="nao-imprime mb-4 flex flex-wrap items-center gap-3">
      <Link href={voltar} className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
        <VoltarIcon aria-hidden="true" />
        Voltar
      </Link>
      <button
        type="button"
        onClick={() => window.print()}
        data-testid="etiquetas-imprimir"
        className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
      >
        <ImprimirIcon aria-hidden="true" />
        Imprimir {total === 1 ? "a etiqueta" : `as ${total} etiquetas`}
      </button>
      <p className="text-app-label text-lichen">Papel 60 × 40 mm, sem margem, uma etiqueta por página. Nas opções de impressão, escolha escala 100%.</p>
    </div>
  );
}
