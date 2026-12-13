"use client";

/**
 * AjusteLiganteFormPanel — ajuste de estoque de ligante dentro da usina
 * (drill-down T-98 item 4). Derivado do AjusteEstoqueFormPanel de
 * /estoque-ligante, sem o select de usina — o contexto é a própria página.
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
import type { SelectOption } from "@/lib/nfe/queries";
import type { TanqueOption } from "@/lib/tanque_ligante/schema";
import { criarAjusteLiganteAction, type AjusteActionState } from "./actions";

import { inputCls } from "@/components/ui/inputCls";
export interface AjusteLiganteFormPanelProps {
  usinaId: string;
  ligantes: SelectOption[];
  /** T-104: tanques ativos desta usina — filtrados client-side pelo ligante escolhido. */
  tanques?: TanqueOption[];
}


export function AjusteLiganteFormPanel({
  usinaId,
  ligantes,
  tanques = [],
}: AjusteLiganteFormPanelProps) {
  const router = useRouter();
  const [liganteId, setLiganteId] = useState("");
  const [tanqueId, setTanqueId] = useState("");
  const [modo, setModo] = useState<AjusteEstoqueModo>("entrada");
  const [quantidade, setQuantidade] = useState("");
  const [motivo, setMotivo] = useState("");
  const [state, setState] = useState<AjusteActionState | null>(null);
  const [pending, setPending] = useState(false);

  // Tanques desta usina com o ligante escolhido — usina já é fixa (contexto
  // da página), então o filtro relevante aqui é só o ligante.
  const tanquesDoLigante = liganteId
    ? tanques.filter((t) => t.ligante_id === liganteId)
    : [];

  const fieldError = (field: string): string | undefined =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarAjusteLiganteAction(usinaId, {
          ligante_id: liganteId,
          tanque_id: tanqueId || undefined,
          modo,
          quantidade_t: Number(quantidade),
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
ctaLabel="+ Novo ajuste"
      title="Ajuste de estoque de ligante"
      testId="ajuste-ligante-form-panel"
    >
      <form onSubmit={onSubmit} className="space-y-4 pt-3 max-w-xl" data-testid="ajuste-ligante-form">
        <div>
          <label htmlFor="ajuste-ligante-ligante" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Ligante *
          </label>
          <select
            id="ajuste-ligante-ligante"
            value={liganteId}
            onChange={(e) => {
              setLiganteId(e.target.value);
              setTanqueId(""); // tanque anterior pode não pertencer ao novo ligante
            }}
            className={inputCls(!!fieldError("ligante_id"))}
            data-testid="ajuste-ligante-ligante"
          >
            <option value="">Selecione…</option>
            {ligantes.map((l) => (
              <option key={l.id} value={l.id}>{l.codigo ? `${l.codigo} · ${l.nome}` : l.nome}</option>
            ))}
          </select>
          {fieldError("ligante_id") && (
            <p className="text-app-label text-status-block-text mt-1">{fieldError("ligante_id")}</p>
          )}
        </div>

        {tanquesDoLigante.length > 0 && (
          <div>
            <label htmlFor="ajuste-ligante-tanque" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Tanque
            </label>
            <select
              id="ajuste-ligante-tanque"
              value={tanqueId}
              onChange={(e) => setTanqueId(e.target.value)}
              className={inputCls(!!fieldError("tanque_id"))}
              data-testid="ajuste-ligante-tanque"
            >
              <option value="">Estoque geral da usina (sem tanque específico)</option>
              {tanquesDoLigante.map((t) => (
                <option key={t.id} value={t.id}>{t.codigo}</option>
              ))}
            </select>
            {fieldError("tanque_id") && (
              <p className="text-app-label text-status-block-text mt-1">{fieldError("tanque_id")}</p>
            )}
          </div>
        )}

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
          <label htmlFor="ajuste-ligante-quantidade" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Quantidade (t) *
          </label>
          <input
            id="ajuste-ligante-quantidade"
            type="number"
            step="0.001"
            min={0}
            inputMode="decimal"
            value={quantidade}
            onChange={(e) => setQuantidade(e.target.value)}
            className={inputCls(!!fieldError("quantidade_t"))}
            data-testid="ajuste-ligante-quantidade"
          />
          {fieldError("quantidade_t") && (
            <p className="text-app-label text-status-block-text mt-1">{fieldError("quantidade_t")}</p>
          )}
        </div>

        <div>
          <label htmlFor="ajuste-ligante-motivo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Motivo *
          </label>
          <textarea
            id="ajuste-ligante-motivo"
            rows={2}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ex.: inventário físico do tanque 2, medido em 21/08"
            className={inputCls(!!fieldError("motivo"))}
            data-testid="ajuste-ligante-motivo"
          />
          {fieldError("motivo") && (
            <p className="text-app-label text-status-block-text mt-1">{fieldError("motivo")}</p>
          )}
        </div>

        {state && !state.ok && state.error && (
          <p className="text-app-body text-status-block-text" role="alert" data-testid="ajuste-ligante-form-error">
            {state.error}
          </p>
        )}
        {state && state.ok && (
          <p className="text-app-body text-status-ok-text" role="status" data-testid="ajuste-ligante-form-success">
            Ajuste lançado com sucesso.
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="ajuste-ligante-btn-salvar"
        >
          {pending ? "Salvando…" : "Lançar ajuste"}
        </button>
      </form>
    </FormPanel>
  );
}
