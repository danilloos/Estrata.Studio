"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { TrechoFields } from "@/components/trecho/TrechoFields";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { useGeoCaptura } from "@/lib/hooks/useGeoCaptura";
import { FRESAGEM_FORM_SCHEMA, type FresagemFormValues } from "@/lib/fresagem/schema";
import type { TrechoSentido, TrechoPista, TrechoFaixa } from "@/lib/trecho/status";
import type { EmpreiteiraOption } from "@/lib/empreiteira/schema";
import type { UsinaOption } from "@/lib/usina/schema";
import type { PilhaOption } from "@/lib/pilha/schema";
import { criarFresagemAction, type FresagemActionState } from "./actions";

import { inputCls } from "@/components/ui/inputCls";
import { mensagemDeCampo } from "@/lib/form/field-errors";
import { NovoIcon } from "@/components/icons/acao";
/**
 * FresagemFormPanel (Fase 2) — espelha DimensionamentoFormPanel: RHF +
 * zodResolver + TrechoFields (origem km/intervalo+coordenada). Sem
 * useFieldArray (fresagem não tem sub-lista, diferente de camadas).
 *
 * T-96: destino polimórfico — `destino_tipo` alterna entre "Pátio de
 * fresado" e "Usina (direto)", mesmo padrão de toggle já usado no
 * `metodo_teor` do FE20.
 */
export interface FresagemFormPanelProps {
  empreiteiras: EmpreiteiraOption[];
  equipamentos: { id: string; nome: string }[];
  patios: PilhaOption[];
  usinas: UsinaOption[];
}


function buildDefaults(): FresagemFormValues {
  return {
    rodovia: "",
    km_inicial: 0,
    km_final: 0,
    sentido: "crescente",
    pista: "principal",
    faixa: "faixa_1",
    latitude: 0,
    longitude: 0,
    empreiteira_id: "",
    equipamento_id: "",
    destino_tipo: "patio",
    patio_id: "",
    usina_id: "",
    data: "",
    hora: "",
    volume_m3: 0,
    largura_m: 0,
    placa_caminhao: "",
    observacao: undefined,
  };
}

export function FresagemFormPanel({ empreiteiras, equipamentos, patios, usinas }: FresagemFormPanelProps) {
  const router = useRouter();
  const capturarGeo = useGeoCaptura();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<FresagemActionState>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<FresagemFormValues>({
    resolver: zodResolver(FRESAGEM_FORM_SCHEMA),
    defaultValues: buildDefaults(),
  });

  const sentido = watch("sentido");
  const pista = watch("pista");
  const faixa = watch("faixa");
  const destinoTipo = watch("destino_tipo");

  const registerAdapter = (
    name: string,
    options?: { setValueAs?: (v: unknown) => unknown }
  ) => register(name as keyof FresagemFormValues, options as never) as never as React.InputHTMLAttributes<HTMLInputElement>;

  function fieldError(name: string): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  const onSubmit = handleSubmit((values) => {
    const fd = new FormData();
    fd.append("rodovia", values.rodovia);
    fd.append("km_inicial", String(values.km_inicial));
    fd.append("km_final", String(values.km_final));
    fd.append("sentido", values.sentido);
    fd.append("pista", values.pista);
    fd.append("faixa", values.faixa);
    fd.append("latitude", String(values.latitude));
    fd.append("longitude", String(values.longitude));
    fd.append("empreiteira_id", values.empreiteira_id);
    fd.append("equipamento_id", values.equipamento_id);
    fd.append("destino_tipo", values.destino_tipo);
    if (values.destino_tipo === "patio") fd.append("patio_id", values.patio_id ?? "");
    if (values.destino_tipo === "usina") fd.append("usina_id", values.usina_id ?? "");
    fd.append("data", values.data);
    fd.append("hora", values.hora);
    fd.append("volume_m3", String(values.volume_m3));
    fd.append("largura_m", String(values.largura_m));
    fd.append("placa_caminhao", values.placa_caminhao);
    if (values.observacao) fd.append("observacao", values.observacao);

    setPending(true);
    void (async () => {
      try {
        const geo = await capturarGeo();
        if (geo.lat != null) fd.append("capturado_lat", String(geo.lat));
        if (geo.lng != null) fd.append("capturado_lng", String(geo.lng));

        const result = await criarFresagemAction(null, fd);
        setState(result);
        if (result?.ok) {
          router.push(`/fresagem/${result.id}`);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5 max-w-3xl" data-testid="fresagem-form">
      <TrechoFields
        register={registerAdapter}
        errors={{
          rodovia: fieldError("rodovia"),
          km_inicial: fieldError("km_inicial"),
          km_final: fieldError("km_final"),
          sentido: fieldError("sentido"),
          pista: fieldError("pista"),
          faixa: fieldError("faixa"),
          latitude: fieldError("latitude"),
          longitude: fieldError("longitude"),
        }}
        sentidoValue={sentido}
        pistaValue={pista}
        faixaValue={faixa}
        onSentidoChange={(v: TrechoSentido) => setValue("sentido", v)}
        onPistaChange={(v: TrechoPista) => setValue("pista", v)}
        onFaixaChange={(v: TrechoFaixa) => setValue("faixa", v)}
        testIdPrefix="fresagem"
        onCoordenadasResolved={(lat, lng) => {
          setValue("latitude", lat);
          setValue("longitude", lng);
        }}
      />

      <fieldset className="border border-subtle rounded-md p-4 space-y-4">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">Operação</legend>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="fresagem-empreiteira" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Empresa (empreiteira) *
            </label>
            <select
              id="fresagem-empreiteira"
              className={inputCls(!!fieldError("empreiteira_id"))}
              data-testid="fresagem-input-empreiteira"
              {...register("empreiteira_id")}
            >
              <option value="">Selecione…</option>
              {empreiteiras.map((e) => (
                <option key={e.id} value={e.id}>{e.nome}</option>
              ))}
            </select>
            {fieldError("empreiteira_id") && <p className="text-app-label text-status-block-text mt-1">{fieldError("empreiteira_id")}</p>}
          </div>
          <div>
            <label htmlFor="fresagem-equipamento" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Equipamento (fresadora) *
            </label>
            <select
              id="fresagem-equipamento"
              className={inputCls(!!fieldError("equipamento_id"))}
              data-testid="fresagem-input-equipamento"
              {...register("equipamento_id")}
            >
              <option value="">Selecione…</option>
              {equipamentos.map((e) => (
                <option key={e.id} value={e.id}>{e.nome}</option>
              ))}
            </select>
            {fieldError("equipamento_id") && <p className="text-app-label text-status-block-text mt-1">{fieldError("equipamento_id")}</p>}
          </div>
          <div>
            <span className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Destino *
            </span>
            <div className="flex gap-1 mb-1.5" role="radiogroup" aria-label="Tipo de destino">
              <button
                type="button"
                className={clsx(
                  "flex-1 px-3 py-2 border rounded-md text-app-body font-semibold transition-colors",
                  destinoTipo === "patio" ? "border-accent-500 bg-accent-50 text-forest-ink" : "border-subtle text-lichen"
                )}
                data-testid="fresagem-destino-patio"
                onClick={() => setValue("destino_tipo", "patio")}
              >
                Pátio de fresado
              </button>
              <button
                type="button"
                className={clsx(
                  "flex-1 px-3 py-2 border rounded-md text-app-body font-semibold transition-colors",
                  destinoTipo === "usina" ? "border-accent-500 bg-accent-50 text-forest-ink" : "border-subtle text-lichen"
                )}
                data-testid="fresagem-destino-usina"
                onClick={() => setValue("destino_tipo", "usina")}
              >
                Usina (direto)
              </button>
            </div>
            {destinoTipo === "patio" ? (
              <>
                <select
                  id="fresagem-patio"
                  className={inputCls(!!fieldError("patio_id"))}
                  data-testid="fresagem-input-patio"
                  {...register("patio_id")}
                >
                  <option value="">Selecione o pátio…</option>
                  {patios.map((p) => (
                    <option key={p.id} value={p.id}>{p.nome}</option>
                  ))}
                </select>
                {fieldError("patio_id") && <p className="text-app-label text-status-block-text mt-1">{fieldError("patio_id")}</p>}
              </>
            ) : (
              <>
                <select
                  id="fresagem-usina"
                  className={inputCls(!!fieldError("usina_id"))}
                  data-testid="fresagem-input-usina"
                  {...register("usina_id")}
                >
                  <option value="">Selecione a usina…</option>
                  {usinas.map((u) => (
                    <option key={u.id} value={u.id}>{u.nome}</option>
                  ))}
                </select>
                {fieldError("usina_id") && <p className="text-app-label text-status-block-text mt-1">{fieldError("usina_id")}</p>}
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <div>
            <label htmlFor="fresagem-data" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Data *
            </label>
            <input
              id="fresagem-data"
              type="date"
              className={inputCls(!!fieldError("data"))}
              data-testid="fresagem-input-data"
              {...register("data")}
            />
            {fieldError("data") && <p className="text-app-label text-status-block-text mt-1">{fieldError("data")}</p>}
          </div>
          <div>
            <label htmlFor="fresagem-hora" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Hora *
            </label>
            <input
              id="fresagem-hora"
              type="time"
              className={inputCls(!!fieldError("hora"))}
              data-testid="fresagem-input-hora"
              {...register("hora")}
            />
            {fieldError("hora") && <p className="text-app-label text-status-block-text mt-1">{fieldError("hora")}</p>}
          </div>
          <div>
            <label htmlFor="fresagem-volume" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Volume (m³) *
            </label>
            <input
              id="fresagem-volume"
              type="number"
              step="0.01"
              inputMode="decimal"
              className={inputCls(!!fieldError("volume_m3"))}
              data-testid="fresagem-input-volume"
              {...register("volume_m3", { valueAsNumber: true })}
            />
            {fieldError("volume_m3") && <p className="text-app-label text-status-block-text mt-1">{fieldError("volume_m3")}</p>}
          </div>
          <div>
            <label htmlFor="fresagem-largura" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Largura da remoção (m) *
            </label>
            <input
              id="fresagem-largura"
              type="number"
              step="0.01"
              inputMode="decimal"
              className={inputCls(!!fieldError("largura_m"))}
              data-testid="fresagem-input-largura"
              {...register("largura_m", { valueAsNumber: true })}
            />
            {fieldError("largura_m") && <p className="text-app-label text-status-block-text mt-1">{fieldError("largura_m")}</p>}
          </div>
        </div>

        <div>
          <label htmlFor="fresagem-placa" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Placa do caminhão de transporte *
          </label>
          <input
            id="fresagem-placa"
            placeholder="Ex.: ABC1234 ou ABC1D23"
            className={inputCls(!!fieldError("placa_caminhao"))}
            data-testid="fresagem-input-placa"
            {...register("placa_caminhao")}
          />
          {fieldError("placa_caminhao") && <p className="text-app-label text-status-block-text mt-1">{fieldError("placa_caminhao")}</p>}
        </div>
      </fieldset>

      <div>
        <label htmlFor="fresagem-observacao" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Observação
        </label>
        <textarea
          id="fresagem-observacao"
          rows={3}
          className={inputCls(false)}
          data-testid="fresagem-input-observacao"
          {...register("observacao")}
        />
      </div>

      {state && !state.ok && state.error && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="fresagem-form-error">
          {state.error}
        </p>
      )}

      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-2 whitespace-nowrap"
          data-testid="fresagem-btn-salvar"
        >
          <NovoIcon width={20} height={20} />
          {pending ? "Salvando…" : "Registrar fresagem"}
        </button>
        <button
          type="button"
          onClick={() => router.push("/fresagem")}
          className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
