"use client";

/**
 * ObraHabilitacaoPanel (T-72) — toggle de habilitação do laboratório por obra.
 * RLS exige admin do tenant OU gestor daquela obra (mig 0027 §ol_manage).
 */

import { useState } from "react";
import { toggleObraLaboratorioAction } from "../actions";

export interface ObraHabilitacaoPanelProps {
  laboratorioId: string;
  obras: { id: string; nome: string }[];
  habilitadas: { obra_id: string; ativa: boolean }[];
  /** Obras em que a pessoa habilita laboratório (administrador do cliente ou gestor da obra). */
  podeMudar: readonly string[];
}

export function ObraHabilitacaoPanel({
  laboratorioId,
  obras,
  habilitadas,
  podeMudar,
}: ObraHabilitacaoPanelProps) {
  const habilitadasMap = new Map(habilitadas.map((h) => [h.obra_id, h.ativa]));
  const [estado, setEstado] = useState<Map<string, boolean>>(habilitadasMap);
  // React 18.3.1 — NUNCA startTransition(async ...): isPending não sustenta
  // através do await (armadilha documentada no repo). Padrão canônico:
  // useState manual de pending, molde NfeFormPanel/EmpreiteiraFormPanel.
  const [pendingObraId, setPendingObraId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const toggle = (obraId: string) => {
    const novoValor = !(estado.get(obraId) ?? false);
    setErro(null);
    setPendingObraId(obraId);
    void (async () => {
      try {
        const result = await toggleObraLaboratorioAction(laboratorioId, obraId, novoValor);
        if (result.ok) {
          setEstado((prev) => new Map(prev).set(obraId, novoValor));
        } else {
          setErro(result.error ?? "Falha ao atualizar habilitação.");
        }
      } finally {
        setPendingObraId(null);
      }
    })();
  };

  if (obras.length === 0) {
    return <p className="text-app-label text-lichen">Nenhuma obra visível para habilitar.</p>;
  }

  return (
    <div className="space-y-2">
      {erro && (
        <p className="text-app-label text-status-block-text" role="alert" data-testid="obra-lab-erro">
          {erro}
        </p>
      )}
      <ul className="divide-y divide-subtle">
        {obras.map((obra) => {
          const ativa = estado.get(obra.id) ?? false;
          return (
            <li key={obra.id} className="flex items-center justify-between py-2">
              <span className="text-app-body text-forest-ink">{obra.nome}</span>
              <label className="flex items-center gap-2 cursor-pointer">
                {podeMudar.includes(obra.id) && (
                  <input
                    type="checkbox"
                    checked={ativa}
                    disabled={pendingObraId === obra.id}
                    onChange={() => toggle(obra.id)}
                    data-testid={`obra-lab-toggle-${obra.id}`}
                  />
                )}
                <span className="text-app-label text-lichen">
                  {ativa ? "Habilitado" : "Desabilitado"}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
