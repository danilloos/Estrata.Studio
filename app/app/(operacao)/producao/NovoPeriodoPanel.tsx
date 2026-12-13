"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { criarPeriodoMedicaoAction, type CreatePeriodoState } from "./actions";
import type { EmpreiteiraOption } from "@/lib/empreiteira/schema";

export interface NovoPeriodoPanelProps {
  empreiteiras: EmpreiteiraOption[];
}

/** Abertura de novo período de medição (T-29.D) — colapsado por padrão. */
export function NovoPeriodoPanel({ empreiteiras }: NovoPeriodoPanelProps) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [mes, setMes] = useState("");
  const [empreiteiraId, setEmpreiteiraId] = useState(
    empreiteiras[0]?.id ?? ""
  );
  const [state, setState] = useState<CreatePeriodoState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarPeriodoMedicaoAction({
          mes_referencia: mes ? `${mes}-01` : "",
          empreiteira_id: empreiteiraId,
        });
        setState(result);
        if (result.ok) {
          router.push(`/producao/${result.periodoId}`);
        }
      } finally {
        setPending(false);
      }
    })();
  }

  if (empreiteiras.length === 0) return null;

  return (
    <FormPanel
      title="Novo período de medição"
      ctaLabel="+ Novo período"
      open={aberto}
      onOpenChange={setAberto}
    >
    <form
      onSubmit={onSubmit}
      className="space-y-4"
    >
      <label className="block">
        <span className="text-app-label font-medium text-lichen">
          Mês de referência
        </span>
        <input
          type="month"
          value={mes}
          onChange={(e) => setMes(e.target.value)}
          required
          data-testid="novo-periodo-mes"
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
        {fieldError("mes_referencia") && (
          <p className="text-app-label text-status-block-text mt-1">
            {fieldError("mes_referencia")}
          </p>
        )}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">
          Empreiteira
        </span>
        <select
          value={empreiteiraId}
          onChange={(e) => setEmpreiteiraId(e.target.value)}
          data-testid="novo-periodo-empreiteira"
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        >
          {empreiteiras.map((emp) => (
            <option key={emp.id} value={emp.id}>
              {emp.nome}
            </option>
          ))}
        </select>
        {fieldError("empreiteira_id") && (
          <p className="text-app-label text-status-block-text mt-1">
            {fieldError("empreiteira_id")}
          </p>
        )}
      </label>

      {state && !state.ok && (
        <p className="text-app-label text-status-block-text" data-testid="novo-periodo-erro">
          {state.error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm"
          data-testid="novo-periodo-submit"
        >
          {pending ? "Abrindo…" : "Abrir período"}
        </button>
        <button
          type="button"
          onClick={() => setAberto(false)}
          className="btn btn-outline btn-sm"
        >
          Cancelar
        </button>
      </div>
    </form>
    </FormPanel>
  );
}
