"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { useGeoCaptura } from "@/lib/hooks/useGeoCaptura";
import {
  TRANSFERENCIA_RAP_FORM_SCHEMA,
  type TransferenciaRapFormValues,
} from "@/lib/transferencia_rap/schema";
import type { PilhaOption } from "@/lib/pilha/schema";
import type { UsinaOption } from "@/lib/usina/schema";
import { criarTransferenciaRapAction, type TransferenciaRapActionState } from "./actions";

import { inputCls } from "@/components/ui/inputCls";
import { mensagemDeCampo } from "@/lib/form/field-errors";
import { NovoIcon } from "@/components/icons/acao";
/**
 * TransferenciaRapFormPanel (T-98) — espelha FresagemFormPanel: RHF +
 * zodResolver + geo-auditoria via `useGeoCaptura`. Sem TrechoFields (a
 * transferência não tem origem geo própria — a origem é a pilha, que já
 * tem sua própria lat/lng cadastrada).
 */
export interface TransferenciaRapFormPanelProps {
  pilhas: PilhaOption[];
  usinas: UsinaOption[];
}


function buildDefaults(): TransferenciaRapFormValues {
  return {
    pilha_origem_id: "",
    usina_destino_id: "",
    data: "",
    hora: "",
    volume_m3: 0,
    placa_caminhao: "",
    observacao: undefined,
  };
}

export function TransferenciaRapFormPanel({ pilhas, usinas }: TransferenciaRapFormPanelProps) {
  const router = useRouter();
  const capturarGeo = useGeoCaptura();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<TransferenciaRapActionState>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<TransferenciaRapFormValues>({
    resolver: zodResolver(TRANSFERENCIA_RAP_FORM_SCHEMA),
    defaultValues: buildDefaults(),
  });

  function fieldError(name: string): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  const onSubmit = handleSubmit((values) => {
    const fd = new FormData();
    fd.append("pilha_origem_id", values.pilha_origem_id);
    fd.append("usina_destino_id", values.usina_destino_id);
    fd.append("data", values.data);
    fd.append("hora", values.hora);
    fd.append("volume_m3", String(values.volume_m3));
    fd.append("placa_caminhao", values.placa_caminhao);
    if (values.observacao) fd.append("observacao", values.observacao);

    setPending(true);
    void (async () => {
      try {
        const geo = await capturarGeo();
        if (geo.lat != null) fd.append("capturado_lat", String(geo.lat));
        if (geo.lng != null) fd.append("capturado_lng", String(geo.lng));

        const result = await criarTransferenciaRapAction(null, fd);
        setState(result);
        if (result?.ok) {
          router.push("/rap/transferencias");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5 max-w-2xl" data-testid="transferencia-rap-form">
      <fieldset className="border border-subtle rounded-md p-4 space-y-4">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">Transferência</legend>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="transferencia-pilha" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Pilha de origem *
            </label>
            <select
              id="transferencia-pilha"
              className={inputCls(!!fieldError("pilha_origem_id"))}
              data-testid="transferencia-input-pilha"
              {...register("pilha_origem_id")}
            >
              <option value="">Selecione…</option>
              {pilhas.map((p) => (
                <option key={p.id} value={p.id}>{p.nome}</option>
              ))}
            </select>
            {fieldError("pilha_origem_id") && <p className="text-app-label text-status-block-text mt-1">{fieldError("pilha_origem_id")}</p>}
          </div>
          <div>
            <label htmlFor="transferencia-usina" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Usina de destino *
            </label>
            <select
              id="transferencia-usina"
              className={inputCls(!!fieldError("usina_destino_id"))}
              data-testid="transferencia-input-usina"
              {...register("usina_destino_id")}
            >
              <option value="">Selecione…</option>
              {usinas.map((u) => (
                <option key={u.id} value={u.id}>{u.nome}</option>
              ))}
            </select>
            {fieldError("usina_destino_id") && <p className="text-app-label text-status-block-text mt-1">{fieldError("usina_destino_id")}</p>}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="transferencia-data" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Data *
            </label>
            <input
              id="transferencia-data"
              type="date"
              className={inputCls(!!fieldError("data"))}
              data-testid="transferencia-input-data"
              {...register("data")}
            />
            {fieldError("data") && <p className="text-app-label text-status-block-text mt-1">{fieldError("data")}</p>}
          </div>
          <div>
            <label htmlFor="transferencia-hora" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Hora *
            </label>
            <input
              id="transferencia-hora"
              type="time"
              className={inputCls(!!fieldError("hora"))}
              data-testid="transferencia-input-hora"
              {...register("hora")}
            />
            {fieldError("hora") && <p className="text-app-label text-status-block-text mt-1">{fieldError("hora")}</p>}
          </div>
          <div>
            <label htmlFor="transferencia-volume" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Volume (m³) *
            </label>
            <input
              id="transferencia-volume"
              type="number"
              step="0.01"
              inputMode="decimal"
              className={inputCls(!!fieldError("volume_m3"))}
              data-testid="transferencia-input-volume"
              {...register("volume_m3", { valueAsNumber: true })}
            />
            {fieldError("volume_m3") && <p className="text-app-label text-status-block-text mt-1">{fieldError("volume_m3")}</p>}
          </div>
        </div>

        <div>
          <label htmlFor="transferencia-placa" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Placa do caminhão de transporte *
          </label>
          <input
            id="transferencia-placa"
            placeholder="Ex.: ABC1234 ou ABC1D23"
            className={inputCls(!!fieldError("placa_caminhao"))}
            data-testid="transferencia-input-placa"
            {...register("placa_caminhao")}
          />
          {fieldError("placa_caminhao") && <p className="text-app-label text-status-block-text mt-1">{fieldError("placa_caminhao")}</p>}
        </div>
      </fieldset>

      <div>
        <label htmlFor="transferencia-observacao" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Observação
        </label>
        <textarea
          id="transferencia-observacao"
          rows={3}
          className={inputCls(false)}
          data-testid="transferencia-input-observacao"
          {...register("observacao")}
        />
      </div>

      {state && !state.ok && state.error && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="transferencia-form-error">
          {state.error}
        </p>
      )}

      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-2 whitespace-nowrap"
          data-testid="transferencia-btn-salvar"
        >
          <NovoIcon width={20} height={20} />
          {pending ? "Salvando…" : "Registrar transferência"}
        </button>
        <button
          type="button"
          onClick={() => router.push("/rap/transferencias")}
          className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
