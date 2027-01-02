"use client";

import { useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useForm } from "react-hook-form";
import clsx from "clsx";
import { FormPanel } from "@/components/ui/FormPanel";
import { TipBasic } from "@/components/ui/TipBasic";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TrechoFields, parseDecimalNumber } from "@/components/trecho/TrechoFields";
import {
  ETAPAS_SERVICO,
  ETAPA_SERVICO_LABEL,
  PRODUCAO_UNIDADES,
  PRODUCAO_UNIDADE_LABEL,
  type EtapaServico,
  type ProducaoUnidade,
} from "@/lib/trecho/status";
import {
  PRODUCAO_ETAPA_FORM_SCHEMA,
  type ProducaoEtapaFormValues,
} from "@/lib/trecho/producao/schema";
import { type EmpreiteiraOption } from "@/lib/empreiteira/schema";
import { type PeriodoMedicaoListRow } from "@/lib/trecho/periodo/schema";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { createProducaoEtapaAction, type CreateProducaoState } from "./actions";
import { FieldGroup } from "@/components/ui/FieldGroup";

import { inputClsPaper } from "@/components/ui/inputCls";
import { mensagemDeCampo } from "@/lib/form/field-errors";
/**
 * ProducaoFormPanel (T-29 step 2 form)
 *
 * FormPanel expansível para cadastrar produção por etapa em um período.
 * Estrutura:
 *   1. TrechoFields compartilhado (rodovia, KM, sentido, pista, faixa, lat, lng)
 *   2. Linha específica da produção:
 *        - etapa_servico (SegmentedControl 8 valores)
 *        - etapa_outro_descricao (text, só quando etapa_servico='outro')
 *        - empreiteira_id (select — empreiteiras vinculadas à obra)
 *        - quantidade (>0) + unidade (SegmentedControl m3/m2/t/ml)
 *        - valor_unitario (opcional)
 *
 * Gate de status (crítico): `disabled={!isAberto}` desabilita submit quando o
 * período não está aberto. A action re-checa antes do insert (defense in depth).
 *
 * 2 inserts sequenciais via createProducaoEtapaAction:
 *   trecho → producao_etapa (sem RPC; sem transação distribuída).
 */
export interface ProducaoFormPanelProps {
  periodo: PeriodoMedicaoListRow;
  empreiteiras: EmpreiteiraOption[];
  disabled?: boolean;
  /** `podeVerValor` (lib/auth.ts), calculado na página. Sem ele, o campo de valor não existe e nada de valor é enviado. */
  podeVerValor?: boolean;
}

export function ProducaoFormPanel({
  periodo,
  empreiteiras,
  disabled = false,
  podeVerValor = false,
}: ProducaoFormPanelProps) {
  // T-61.2 (padrão NfeFormPanel): pending manual — React 18 não sustenta
  // isPending de useTransition através de await.
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<CreateProducaoState>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<ProducaoEtapaFormValues>({
    resolver: zodResolver(PRODUCAO_ETAPA_FORM_SCHEMA),
    defaultValues: {
      rodovia: "",
      km_inicial: undefined,
      km_final: undefined,
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_1",
      latitude: undefined,
      longitude: undefined,
      periodo_medicao_id: periodo.id,
      empreiteira_id: "",
      etapa_servico: "base_pavimentacao",
      etapa_outro_descricao: "",
      quantidade: undefined,
      unidade: "m3",
      valor_unitario: undefined,
    } as Partial<ProducaoEtapaFormValues>,
  });

  const sentido = watch("sentido");
  const pista = watch("pista");
  const faixa = watch("faixa");
  const etapa = watch("etapa_servico");
  const unidade = watch("unidade");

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
    fd.append("periodo_medicao_id", values.periodo_medicao_id);
    fd.append("empreiteira_id", values.empreiteira_id);
    fd.append("etapa_servico", values.etapa_servico);
    if (values.etapa_outro_descricao) {
      fd.append("etapa_outro_descricao", values.etapa_outro_descricao);
    }
    fd.append("quantidade", String(values.quantidade));
    fd.append("unidade", values.unidade);
    if (podeVerValor && values.valor_unitario !== undefined) {
      fd.append("valor_unitario", String(values.valor_unitario));
    }

    setPending(true);
    void (async () => {
      try {

        const result = await createProducaoEtapaAction(null, fd);
        setState(result);
        if (result?.ok) {
          reset({
            ...values,
            rodovia: "",
            km_inicial: undefined,
            km_final: undefined,
            latitude: undefined,
            longitude: undefined,
            etapa_outro_descricao: "",
            quantidade: undefined,
            valor_unitario: undefined,
          } as Partial<ProducaoEtapaFormValues>);
        }
      } finally {
        setPending(false);
      }
    })();
  });

  const serverError = state && !state.ok ? state.error : null;
  const success = state?.ok ? true : false;
  const isLocked = disabled || pending;

  function fieldError(name: keyof ProducaoEtapaFormValues): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  // Adaptador: converte `register` do RHF para a assinatura esperada por
  // TrechoFields.
  const registerAdapter = (
    name: string,
    options?: { setValueAs?: (v: unknown) => unknown }
  ) =>
    register(
      name as keyof ProducaoEtapaFormValues,
      options as never
    ) as never as React.InputHTMLAttributes<HTMLInputElement>;

  return (
    <FormPanel
      ctaLabel="+ Nova produção"
      title="Cadastrar nova produção"
      subtitle="Os campos marcados com * são obrigatórios."
      data-testid="producao-form-panel"
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4 pt-3">
        {serverError && (
          <div
            role="alert"
            className="bg-status-block-bg text-status-block-text text-app-body rounded-md px-3 py-2"
            data-testid="producao-form-server-error"
          >
            {serverError}
          </div>
        )}
        {success && (
          <div
            role="status"
            className="bg-status-ok-bg text-status-ok-text text-app-body rounded-md px-3 py-2"
            data-testid="producao-form-success"
          >
            {state?.ok && state.aviso ? state.aviso : "Produção salva. Aparece na listagem abaixo."}
          </div>
        )}

        {/* Hidden: periodo_medicao_id (do contexto do período) */}
        <input
          type="hidden"
          data-testid="producao-periodo_medicao_id"
          {...register("periodo_medicao_id")}
        />

        {/* Bloco 1: campos compartilhados do trecho */}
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
          onSentidoChange={(v) =>
            setValue("sentido", v, { shouldValidate: true })
          }
          onPistaChange={(v) => setValue("pista", v, { shouldValidate: true })}
          onFaixaChange={(v) => setValue("faixa", v, { shouldValidate: true })}
          testIdPrefix="producao-trecho"
          onCoordenadasResolved={(lat, lng) => {
            setValue("latitude", lat, { shouldValidate: true });
            setValue("longitude", lng, { shouldValidate: true });
          }}
        />

        {/* Bloco 2: etapa_servico + empreiteira */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Etapa de serviço *"
                  text="Etapa construtiva do pavimento. Cada uma é validada e liberada para pagamento em separado. Capa asfáltica: camada superficial. Concreto asfáltico: material CBUQ, que também pode estar na base. Pavimento fresado: RAP reaproveitado."
                />
              </span>
            }
            error={fieldError("etapa_servico")}
            htmlFor="etapa_servico"
            data-testid="producao-etapa-field"
          >
            <SegmentedControl
              options={ETAPAS_SERVICO.map((e) => ({
                value: e,
                label: ETAPA_SERVICO_LABEL[e],
              }))}
              value={etapa}
              onChange={(v) =>
                setValue("etapa_servico", v as EtapaServico, {
                  shouldValidate: true,
                })
              }
              ariaLabel="Etapa de serviço"
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Empreiteira *"
                  text="Quem executou esta etapa. A lista traz as empreiteiras vinculadas a esta obra."
                />
              </span>
            }
            error={fieldError("empreiteira_id")}
            htmlFor="empreiteira_id"
          >
            <select
              id="empreiteira_id"
              data-testid="producao-empreiteira_id"
              defaultValue=""
              {...register("empreiteira_id")}
              className={inputClsPaper(!!fieldError("empreiteira_id"))}
            >
              <option value="">— Selecione —</option>
              {empreiteiras.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
              {empreiteiras.length === 0 && (
                <option value="" disabled>
                  Nenhuma empreiteira vinculada
                </option>
              )}
            </select>
          </FieldGroup>
        </div>

        {/* Bloco 3: etapa_outro_descricao condicional */}
        {etapa === "outro" && (
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Descreva a etapa *"
                  text="Descreva a etapa em até 200 caracteres. Obrigatório quando a etapa é Outro."
                />
              </span>
            }
            error={fieldError("etapa_outro_descricao")}
            htmlFor="etapa_outro_descricao"
          >
            <input
              id="etapa_outro_descricao"
              type="text"
              maxLength={200}
              data-testid="producao-etapa_outro_descricao"
              placeholder="Ex.: Instalação de dreno subterrâneo"
              className={inputClsPaper(!!fieldError("etapa_outro_descricao"))}
              {...register("etapa_outro_descricao")}
            />
          </FieldGroup>
        )}

        {/* Bloco 4: quantidade + unidade + valor_unitario */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Quantidade *"
                  text="Quanto foi executado nesta etapa, na unidade escolhida ao lado. Precisa ser maior que zero."
                />
              </span>
            }
            error={fieldError("quantidade")}
            htmlFor="quantidade"
          >
            <input
              id="quantidade"
              type="number"
              step="0.001"
              min={0}
              inputMode="decimal"
              data-testid="producao-quantidade"
              placeholder="Ex.: 1500"
              className={inputClsPaper(!!fieldError("quantidade"))}
              {...register("quantidade", {
                setValueAs: parseDecimalNumber,
              })}
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Unidade *"
                  text="Unidade da quantidade. m³ = volume (camadas espessas); m² = área (capas delgadas); t = massa (CBUQ por peso); ml = metros lineares (serviços alongados)."
                />
              </span>
            }
            error={fieldError("unidade")}
            htmlFor="unidade"
            data-testid="producao-unidade-field"
          >
            <SegmentedControl
              options={PRODUCAO_UNIDADES.map((u) => ({
                value: u,
                label: PRODUCAO_UNIDADE_LABEL[u],
              }))}
              value={unidade}
              onChange={(v) =>
                setValue("unidade", v as ProducaoUnidade, {
                  shouldValidate: true,
                })
              }
              ariaLabel="Unidade de produção"
            />
          </FieldGroup>

          {podeVerValor && (
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Valor unitário (R$)"
                  text="Valor contratual por unidade. Quando preenchido, entra no valor acumulado do período. Deixe vazio se ainda não souber."
                />
              </span>
            }
            error={fieldError("valor_unitario")}
            htmlFor="valor_unitario"
          >
            <input
              id="valor_unitario"
              type="number"
              step="0.01"
              min={0}
              inputMode="decimal"
              data-testid="producao-valor_unitario"
              placeholder="Opcional — Ex.: 85.50"
              className={inputClsPaper(!!fieldError("valor_unitario"))}
              {...register("valor_unitario", {
                setValueAs: parseDecimalNumber,
              })}
            />
          </FieldGroup>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            onClick={() => {
              reset();
              setState(null);
            }}
            disabled={isLocked}
            className="px-3 py-1.5 rounded-md text-app-body font-semibold text-lichen hover:text-forest-ink disabled:opacity-50"
            data-testid="producao-reset"
          >
            Limpar
          </button>
          <button
            type="submit"
            disabled={isLocked}
            className={clsx(
              "px-4 py-1.5 rounded-md text-app-body font-semibold",
              "bg-accent-700 hover:bg-accent-900 text-paper",
              "transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
              "inline-flex items-center gap-2 whitespace-nowrap"
            )}
            data-testid="producao-submit"
          >
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar produção"}
          </button>
        </div>
      </form>
    </FormPanel>
  );
}

// ---- sub-componentes ----

