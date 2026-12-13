"use client";

/**
 * AjusteRapFormPanel — ajuste de estoque de RAP dentro da usina (drill-down
 * T-98 item 4). Espelha o AjusteLiganteFormPanel sem o select de material:
 * RAP não tem variantes (ledger `rap_ajuste_estoque`, migration 0058).
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  AJUSTE_ESTOQUE_MODOS,
  AJUSTE_ESTOQUE_MODO_LABEL,
  type AjusteEstoqueModo,
} from "@/lib/estoque_ligante/schema";
import { criarAjusteRapAction, type AjusteActionState } from "./actions";

import { inputCls } from "@/components/ui/inputCls";
export interface AjusteRapFormPanelProps {
  usinaId: string;
}


export function AjusteRapFormPanel({ usinaId }: AjusteRapFormPanelProps) {
  const router = useRouter();
  const [modo, setModo] = useState<AjusteEstoqueModo>("entrada");
  const [quantidade, setQuantidade] = useState("");
  const [motivo, setMotivo] = useState("");
  const [state, setState] = useState<AjusteActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string): string | undefined =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarAjusteRapAction(usinaId, {
          modo,
          quantidade_m3: Number(quantidade),
          motivo,
        });
        setState(result);
        if (result.ok) {
          setQuantidade("");
          setMotivo("");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <FormPanel
      title="Ajuste de estoque de RAP"
      ctaLabel="+ Novo ajuste de RAP"
      testId="ajuste-rap-form-panel"
    >
      <form onSubmit={onSubmit} className="space-y-4 pt-3 max-w-xl" data-testid="ajuste-rap-form">
        <div>
          <label className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Tipo de ajuste *
          </label>
          <SegmentedControl
            options={AJUSTE_ESTOQUE_MODOS.map((m) => ({ value: m, label: AJUSTE_ESTOQUE_MODO_LABEL[m] }))}
            value={modo}
            onChange={(v) => setModo(v as AjusteEstoqueModo)}
            ariaLabel="Tipo de ajuste"
          />
        </div>

        <div>
          <label htmlFor="ajuste-rap-quantidade" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Quantidade (m³) *
          </label>
          <input
            id="ajuste-rap-quantidade"
            type="number"
            step="0.001"
            min={0}
            inputMode="decimal"
            value={quantidade}
            onChange={(e) => setQuantidade(e.target.value)}
            className={inputCls(!!fieldError("quantidade_m3"))}
            data-testid="ajuste-rap-quantidade"
          />
          {fieldError("quantidade_m3") && (
            <p className="text-app-label text-status-block-text mt-1">{fieldError("quantidade_m3")}</p>
          )}
        </div>

        <div>
          <label htmlFor="ajuste-rap-motivo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Motivo *
          </label>
          <textarea
            id="ajuste-rap-motivo"
            rows={2}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ex.: medição topográfica da pilha P2"
            className={inputCls(!!fieldError("motivo"))}
            data-testid="ajuste-rap-motivo"
          />
          {fieldError("motivo") && (
            <p className="text-app-label text-status-block-text mt-1">{fieldError("motivo")}</p>
          )}
        </div>

        {state && !state.ok && state.error && (
          <p className="text-app-body text-status-block-text" role="alert" data-testid="ajuste-rap-form-error">
            {state.error}
          </p>
        )}
        {state && state.ok && (
          <p className="text-app-body text-status-ok-text" role="status" data-testid="ajuste-rap-form-success">
            Ajuste lançado com sucesso.
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="ajuste-rap-btn-salvar"
        >
          {pending ? "Salvando…" : "Lançar ajuste"}
        </button>
      </form>
    </FormPanel>
  );
}
