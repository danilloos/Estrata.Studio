"use client";

import { useState } from "react";
import { recalcularFichasDoTracoAction, type RecalcularTracoState } from "./actions";

/**
 * Recálculo das fichas do traço pela curva de projeto (T-245 C3). Simula primeiro (só conta); aplicar
 * regrava as fichas abertas que mudam. Ficha validada/reprovada nunca é regravada, só avisada.
 */
export function RecalcularFichasDoTraco({ dosagemId }: { dosagemId: string }) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<RecalcularTracoState>(null);

  async function rodar(modo: "simular" | "aplicar") {
    const fd = new FormData();
    fd.set("id", dosagemId);
    fd.set("modo", modo);
    setPending(true);
    try {
      setState(await recalcularFichasDoTracoAction(null, fd));
    } finally {
      setPending(false);
    }
  }

  const r = state?.ok ? state.resultado : null;
  return (
    <section
      className="bg-paper border border-subtle rounded-lg p-5 space-y-3"
      aria-label="Recalcular fichas do traço"
      data-testid="dosagem-recalcular-fichas"
    >
      <h2 className="font-sans font-bold text-forest-ink text-sm">Fichas deste traço</h2>
      <p className="text-app-body text-lichen">
        Depois de mudar a curva de projeto, simule para ver quantas fichas mudariam. Fichas validadas ou reprovadas não são alteradas.
      </p>
      <div className="flex gap-3">
        <button type="button" className="btn btn-sm" disabled={pending} onClick={() => void rodar("simular")} data-testid="dosagem-recalcular-simular">
          Simular
        </button>
        <button type="button" className="btn btn-fill btn-sm" disabled={pending} onClick={() => void rodar("aplicar")} data-testid="dosagem-recalcular-aplicar">
          Aplicar nas fichas abertas
        </button>
      </div>
      {state && !state.ok && (
        <p role="alert" className="bg-status-block-bg text-status-block-text text-app-body rounded-md px-3 py-2">{state.error}</p>
      )}
      {r && state?.ok && (
        <p role="status" className="text-app-body" data-testid="dosagem-recalcular-resultado">
          {state.simulado ? "Simulação: " : "Aplicado: "}
          {r.total} ficha(s) no traço · {r.mudariamAbertas} aberta(s) {state.simulado ? "mudariam" : "mudavam"} · {r.mudariamTerminais} validada(s)/reprovada(s) mudariam e não são alteradas
          {!state.simulado && ` · ${r.recalculadas} recalculada(s) · ${r.falhas} falha(s)`}
        </p>
      )}
    </section>
  );
}
