"use client";

/**
 * TanqueFormPanel — cadastro de tanque de ligante dentro da usina (T-104).
 * Mesmo padrão de `AjusteLiganteFormPanel` (form simples com useState, sem
 * react-hook-form — a página já injeta a usina como contexto).
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { inputCls } from "@/components/ui/inputCls";
import type { SelectOption } from "@/lib/nfe/queries";
import { criarTanqueLiganteAction, type AjusteActionState } from "./actions";
import { NovoIcon } from "@/components/icons/acao";

export interface TanqueFormPanelProps {
  usinaId: string;
  ligantes: SelectOption[];
}

export function TanqueFormPanel({ usinaId, ligantes }: TanqueFormPanelProps) {
  const router = useRouter();
  const [liganteId, setLiganteId] = useState("");
  const [codigo, setCodigo] = useState("");
  const [capacidade, setCapacidade] = useState("");
  const [densidade, setDensidade] = useState("");
  const [observacao, setObservacao] = useState("");
  const [state, setState] = useState<AjusteActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string): string | undefined =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarTanqueLiganteAction(usinaId, {
          ligante_id: liganteId,
          codigo,
          capacidade_m3: Number(capacidade),
          densidade_estoque_kgm3: densidade ? Number(densidade) : undefined,
          observacao,
        });
        setState(result);
        if (result.ok) {
          setCodigo("");
          setCapacidade("");
          setDensidade("");
          setObservacao("");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <FormPanel title="Novo tanque" ctaLabel="+ Novo tanque" testId="tanque-form-panel">
      <form onSubmit={onSubmit} className="space-y-4 pt-3 max-w-xl" data-testid="tanque-form">
        <div>
          <label
            htmlFor="tanque-codigo"
            className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5"
          >
            Código *
          </label>
          <input
            id="tanque-codigo"
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            placeholder="Ex.: TQ-01"
            className={inputCls(!!fieldError("codigo"))}
            data-testid="tanque-codigo"
          />
          {fieldError("codigo") && (
            <p className="text-app-label text-status-block-text mt-1">{fieldError("codigo")}</p>
          )}
        </div>

        <div>
          <label
            htmlFor="tanque-ligante"
            className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5"
          >
            Ligante *
          </label>
          <select
            id="tanque-ligante"
            value={liganteId}
            onChange={(e) => setLiganteId(e.target.value)}
            className={inputCls(!!fieldError("ligante_id"))}
            data-testid="tanque-ligante"
          >
            <option value="">Selecione…</option>
            {ligantes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.codigo ? `${l.codigo} · ${l.nome}` : l.nome}
              </option>
            ))}
          </select>
          {fieldError("ligante_id") && (
            <p className="text-app-label text-status-block-text mt-1">
              {fieldError("ligante_id")}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="tanque-capacidade"
              className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5"
            >
              Capacidade (m³) *
            </label>
            <input
              id="tanque-capacidade"
              type="number"
              step="0.01"
              min={0}
              inputMode="decimal"
              value={capacidade}
              onChange={(e) => setCapacidade(e.target.value)}
              className={inputCls(!!fieldError("capacidade_m3"))}
              data-testid="tanque-capacidade"
            />
            {fieldError("capacidade_m3") && (
              <p className="text-app-label text-status-block-text mt-1">
                {fieldError("capacidade_m3")}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="tanque-densidade"
              className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5"
            >
              Densidade (kg/m³)
            </label>
            <input
              id="tanque-densidade"
              type="number"
              step="0.01"
              min={0}
              inputMode="decimal"
              placeholder="Opcional — habilita o nível calculado"
              value={densidade}
              onChange={(e) => setDensidade(e.target.value)}
              className={inputCls(!!fieldError("densidade_estoque_kgm3"))}
              data-testid="tanque-densidade"
            />
            {fieldError("densidade_estoque_kgm3") && (
              <p className="text-app-label text-status-block-text mt-1">
                {fieldError("densidade_estoque_kgm3")}
              </p>
            )}
          </div>
        </div>

        <div>
          <label
            htmlFor="tanque-observacao"
            className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5"
          >
            Observação
          </label>
          <textarea
            id="tanque-observacao"
            rows={2}
            value={observacao}
            onChange={(e) => setObservacao(e.target.value)}
            className={inputCls(!!fieldError("observacao"))}
            data-testid="tanque-observacao"
          />
        </div>

        {state && !state.ok && state.error && (
          <p
            className="text-app-body text-status-block-text"
            role="alert"
            data-testid="tanque-form-error"
          >
            {state.error}
          </p>
        )}
        {state && state.ok && (
          <p
            className="text-app-body text-status-ok-text"
            role="status"
            data-testid="tanque-form-success"
          >
            Tanque cadastrado com sucesso.
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-2 whitespace-nowrap"
          data-testid="tanque-btn-salvar"
        >
          <NovoIcon width={20} height={20} />
          {pending ? "Salvando…" : "Cadastrar tanque"}
        </button>
      </form>
    </FormPanel>
  );
}
