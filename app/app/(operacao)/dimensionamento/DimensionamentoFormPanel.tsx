"use client";

import { useState } from "react";
import { ExcluirIcon, SalvarIcon } from "@/components/icons/acao";
import { useForm, useFieldArray } from "react-hook-form";
import { useRouter } from "next/navigation";
import { TrechoFields } from "@/components/trecho/TrechoFields";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { inputCls } from "@/components/ui/inputCls";
import { mensagemDeCampo } from "@/lib/form/field-errors";
import {
  PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA,
  PAVIMENTO_CAMADA_GRUPO_LABEL,
  type PavimentoDimensionamentoFormValues,
  type PavimentoCamadaTipoRow,
  type PavimentoDimensionamentoDetalheRow,
} from "@/lib/pavimento/schema";
import type {
  TrechoSentido,
  TrechoPista,
  TrechoFaixa,
} from "@/lib/trecho/status";
import {
  createDimensionamentoAction,
  updateDimensionamentoAction,
  type PavimentoDimensionamentoActionState,
} from "./actions";

/**
 * DimensionamentoFormPanel (T-68) — espelha EnsaioCampoFormPanel: RHF +
 * zodResolver + TrechoFields (cabeçalho de localização) + useFieldArray
 * (pilha de camadas). Sem motor de cálculo — cadastro manual do resultado
 * de um dimensionamento feito por fora.
 */
export interface DimensionamentoFormPanelProps {
  tiposCatalogo: readonly PavimentoCamadaTipoRow[];
  dimensionamento?: PavimentoDimensionamentoDetalheRow;
}


function buildDefaults(
  d?: PavimentoDimensionamentoDetalheRow
): PavimentoDimensionamentoFormValues {
  if (!d) {
    return {
      rodovia: "",
      km_inicial: 0,
      km_final: 0,
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_1",
      latitude: 0,
      longitude: 0,
      numero_n: 0,
      numero_referencia: "",
      projetista_nome: "",
      observacao: undefined,
      ativo: true,
      camadas: [{ tipo_id: "", espessura_cm: 0 }],
    };
  }
  return {
    rodovia: d.rodovia,
    km_inicial: d.km_inicial,
    km_final: d.km_final,
    sentido: d.sentido,
    pista: d.pista,
    faixa: d.faixa ?? "faixa_1",
    latitude: d.latitude,
    longitude: d.longitude,
    numero_n: d.numero_n,
    numero_referencia: d.numero_referencia,
    projetista_nome: d.projetista_nome,
    observacao: d.observacao ?? undefined,
    ativo: d.ativo,
    camadas: d.camadas.length > 0
      ? d.camadas.map((c) => ({ tipo_id: c.tipo_id, espessura_cm: c.espessura_cm }))
      : [{ tipo_id: "", espessura_cm: 0 }],
  };
}

export function DimensionamentoFormPanel({
  tiposCatalogo,
  dimensionamento,
}: DimensionamentoFormPanelProps) {
  const router = useRouter();
  const isEdit = !!dimensionamento;

  const [pending, setPending] = useState(false);
  const [state, setState] = useState<PavimentoDimensionamentoActionState>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    control,
    formState: { errors },
  } = useForm<PavimentoDimensionamentoFormValues>({
    resolver: zodResolver(PAVIMENTO_DIMENSIONAMENTO_FORM_SCHEMA),
    defaultValues: buildDefaults(dimensionamento),
  });

  const { fields, append, remove } = useFieldArray({ control, name: "camadas" });

  const sentido = watch("sentido");
  const pista = watch("pista");
  const faixa = watch("faixa");

  const registerAdapter = (
    name: string,
    options?: { setValueAs?: (v: unknown) => unknown }
  ) =>
    register(
      name as keyof PavimentoDimensionamentoFormValues,
      options as never
    ) as never as React.InputHTMLAttributes<HTMLInputElement>;

  function fieldError(name: string): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  const camadasError =
    (errors.camadas as { message?: string } | undefined)?.message ??
    (state && !state.ok ? state.fieldErrors?.camadas : undefined);

  const gruposCatalogo = tiposCatalogo.reduce<Record<string, PavimentoCamadaTipoRow[]>>(
    (acc, tipo) => {
      (acc[tipo.grupo] ??= []).push(tipo);
      return acc;
    },
    {}
  );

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
    fd.append("numero_n", String(values.numero_n));
    fd.append("numero_referencia", values.numero_referencia);
    fd.append("projetista_nome", values.projetista_nome);
    if (values.observacao) fd.append("observacao", values.observacao);
    if (values.ativo) fd.append("ativo", "on");
    values.camadas.forEach((c, i) => {
      fd.append(`camada[${i}][tipo_id]`, c.tipo_id);
      fd.append(`camada[${i}][espessura_cm]`, String(c.espessura_cm));
    });
    if (isEdit) {
      fd.append("id", dimensionamento!.id);
      fd.append("trecho_id", dimensionamento!.trecho_id);
    }

    setPending(true);
    void (async () => {
      try {
        const action = isEdit ? updateDimensionamentoAction : createDimensionamentoAction;
        const result = await action(null, fd);
        setState(result);
        if (result?.ok) {
          router.push(`/dimensionamento/${result.id}`);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5 max-w-3xl" data-testid="dimensionamento-form">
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
        testIdPrefix="dimensionamento"
        onCoordenadasResolved={(lat, lng) => {
          setValue("latitude", lat);
          setValue("longitude", lng);
        }}
      />

      <fieldset className="border border-subtle rounded-md p-4 space-y-4">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">
          Projeto estrutural (informado, não calculado)
        </legend>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="numero_n" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Número N *
            </label>
            <input
              id="numero_n"
              type="number"
              step="0.01"
              inputMode="decimal"
              className={inputCls(!!fieldError("numero_n"))}
              data-testid="dimensionamento-input-numero-n"
              {...register("numero_n", { valueAsNumber: true })}
            />
            {fieldError("numero_n") && (
              <p className="text-app-label text-status-block-text mt-1">{fieldError("numero_n")}</p>
            )}
          </div>
          <div>
            <label htmlFor="numero_referencia" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Nº da prancha / projeto de referência *
            </label>
            <input
              id="numero_referencia"
              className={inputCls(!!fieldError("numero_referencia"))}
              data-testid="dimensionamento-input-numero-referencia"
              {...register("numero_referencia")}
            />
            {fieldError("numero_referencia") && (
              <p className="text-app-label text-status-block-text mt-1">{fieldError("numero_referencia")}</p>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="projetista_nome" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Projetista *
          </label>
          <input
            id="projetista_nome"
            className={inputCls(!!fieldError("projetista_nome"))}
            data-testid="dimensionamento-input-projetista"
            {...register("projetista_nome")}
          />
          {fieldError("projetista_nome") && (
            <p className="text-app-label text-status-block-text mt-1">{fieldError("projetista_nome")}</p>
          )}
        </div>
      </fieldset>

      <fieldset className="border border-subtle rounded-md p-4 space-y-3">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">
          Camadas (topo → base)
        </legend>
        {camadasError && (
          <p className="text-app-label text-status-block-text" role="alert" data-testid="dimensionamento-camadas-error">
            {camadasError}
          </p>
        )}
        <div className="space-y-2">
          {fields.map((field, i) => (
            <div key={field.id} className="flex items-end gap-2" data-testid={`dimensionamento-camada-row-${i}`}>
              <div className="flex-1">
                <label className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
                  Tipo
                </label>
                <select
                  className={inputCls(false)}
                  data-testid={`dimensionamento-camada-tipo-${i}`}
                  {...register(`camadas.${i}.tipo_id` as const)}
                >
                  <option value="">Selecione…</option>
                  {Object.entries(gruposCatalogo).map(([grupo, tipos]) => (
                    <optgroup
                      key={grupo}
                      label={PAVIMENTO_CAMADA_GRUPO_LABEL[grupo as keyof typeof PAVIMENTO_CAMADA_GRUPO_LABEL] ?? grupo}
                    >
                      {tipos.map((t) => (
                        <option key={t.id} value={t.id}>{t.nome}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div className="w-40">
                <label className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
                  Espessura (cm)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  inputMode="decimal"
                  className={inputCls(false)}
                  data-testid={`dimensionamento-camada-espessura-${i}`}
                  {...register(`camadas.${i}.espessura_cm` as const, { valueAsNumber: true })}
                />
              </div>
              <button
                type="button"
                onClick={() => remove(i)}
                disabled={fields.length <= 1}
                className="inline-flex items-center gap-2 px-3 py-2 text-app-body text-status-block-text border border-subtle rounded-md hover:bg-status-block-bg disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                data-testid={`dimensionamento-camada-remover-${i}`}
              >
                <ExcluirIcon width={16} height={16} />
                Remover
              </button>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => append({ tipo_id: "", espessura_cm: 0 })}
          className="text-app-body text-forest-ink font-semibold hover:underline"
          data-testid="dimensionamento-camada-adicionar"
        >
          + Adicionar camada
        </button>
      </fieldset>

      <div>
        <label htmlFor="observacao" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Observação
        </label>
        <textarea
          id="observacao"
          rows={3}
          className={inputCls(false)}
          data-testid="dimensionamento-input-observacao"
          {...register("observacao")}
        />
      </div>

      <label className="flex items-center gap-2 text-app-body text-forest-ink">
        <input type="checkbox" {...register("ativo")} />
        Ativo
      </label>

      {state && !state.ok && state.error && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="dimensionamento-form-error">
          {state.error}
        </p>
      )}

      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="dimensionamento-btn-salvar"
        >
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : isEdit ? "Atualizar" : "Cadastrar"}
        </button>
        <button
          type="button"
          onClick={() => router.push("/dimensionamento")}
          className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
