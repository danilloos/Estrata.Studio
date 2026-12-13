"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { recalcularNomesObrasAction } from "@/lib/admin/obra/actions";
import { formatObrasRenomeadas } from "@/lib/domain/format";

/**
 * T-208 — regera o nome das obras `nome_automatico` da concessão a partir da
 * malha atual (a mesma renomeação que as importações disparam sozinhas).
 */
export function RecalcularNomesObras({ projetoId }: { projetoId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [retorno, setRetorno] = useState<{ ok: boolean; texto: string } | null>(null);

  function recalcular() {
    setPending(true);
    setRetorno(null);
    void (async () => {
      try {
        const r = await recalcularNomesObrasAction(projetoId);
        if (!r.ok) {
          setRetorno({ ok: false, texto: r.error ?? "Não foi possível recalcular os nomes." });
          return;
        }
        const n = r.renomeadas ?? 0;
        setRetorno({ ok: true, texto: n > 0 ? formatObrasRenomeadas(n) : "Nenhuma obra precisou de novo nome." });
        if (n > 0) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button type="button" className="btn btn-sm" disabled={pending} onClick={recalcular}>
        {pending ? "Recalculando…" : "Recalcular nomes das obras"}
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
