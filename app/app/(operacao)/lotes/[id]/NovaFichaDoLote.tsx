"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FE_CODES_COM_LOTE } from "@/lib/ficha/status";
import { criarFichaDoLoteAction } from "./actions_ficha";

/** Botões "+ Ficha FE20" e "+ Ficha FE22" do detalhe do lote (T-227 S4.8, DECISÃO-66). */
export function NovaFichaDoLote({ loteId }: { loteId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [erro, setErro] = useState<string | null>(null);

  function criar(feCode: string) {
    setErro(null);
    start(async () => {
      const r = await criarFichaDoLoteAction(loteId, feCode);
      if (r.ok) router.push(`/fichas/${r.fichaId}`);
      else setErro(r.error);
    });
  }

  return (
    <div className="space-y-1" data-testid="nova-ficha-do-lote">
      <div className="flex gap-2">
        {FE_CODES_COM_LOTE.map((fe) => (
          <button
            key={fe}
            type="button"
            onClick={() => criar(fe)}
            disabled={pending}
            className="px-3 py-1 rounded border border-subtle text-sm font-semibold text-forest-ink disabled:opacity-60"
          >
            {`+ Ficha ${fe}`}
          </button>
        ))}
      </div>
      {erro && (
        <p role="alert" className="text-xs text-status-block-dot">
          {erro}
        </p>
      )}
    </div>
  );
}
