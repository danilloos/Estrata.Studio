"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { recalcularTrechosAction } from "@/lib/admin/trecho/actions";

/** Botão "Recalcular a partir da malha" (T-281): refaz trechos homogêneos e vínculo dos acessos. */
export function RecalcularTrechos({ projetoId }: { projetoId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [retorno, setRetorno] = useState<{ ok: boolean; texto: string } | null>(null);

  function recalcular() {
    setPending(true);
    setRetorno(null);
    void (async () => {
      try {
        const r = await recalcularTrechosAction(projetoId);
        if (!r.ok) {
          setRetorno({ ok: false, texto: r.error ?? "Não foi possível recalcular agora." });
          return;
        }
        setRetorno({
          ok: true,
          texto: `${r.trechos ?? 0} trechos homogêneos na malha e ${r.acessos ?? 0} acessos com obra principal.`,
        });
        router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className="btn btn-sm" disabled={pending} onClick={recalcular}>
        {pending ? "Recalculando…" : "Recalcular a partir da malha"}
      </button>
      {retorno && (
        <p
          className={`text-app-label ${retorno.ok ? "text-status-ok-text" : "text-status-block-text"}`}
          role={retorno.ok ? "status" : "alert"}
        >
          {retorno.texto}
        </p>
      )}
    </div>
  );
}
