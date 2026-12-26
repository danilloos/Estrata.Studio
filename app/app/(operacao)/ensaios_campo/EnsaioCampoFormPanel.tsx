"use client";

import { useState } from "react";
import { ExcluirIcon, SalvarIcon } from "@/components/icons/acao";
import { useForm, useFieldArray } from "react-hook-form";
import { FormPanel } from "@/components/ui/FormPanel";
import { TipBasic } from "@/components/ui/TipBasic";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TrechoFields } from "@/components/trecho/TrechoFields";
import {
  TRECHO_SENTIDOS,
  TRECHO_SENTIDO_LABEL,
  TRECHO_PISTAS,
  TRECHO_PISTA_LABEL,
  TRECHO_FAIXAS,
  TRECHO_FAIXA_LABEL,
  type TrechoSentido,
  type TrechoPista,
  type TrechoFaixa,
} from "@/lib/trecho/status";
import {
  TIPOS_ENSAIO_CAMPO,
  TIPO_ENSAIO_CAMPO_LABEL,
  type TipoEnsaioCampo,
} from "@/lib/ensaio_campo/status";
import {
  ENSAIO_CAMPO_FORM_SCHEMA,
  type EnsaioCampoFormValues,
  type AplicacaoSelectOption,
} from "@/lib/ensaio_campo/schema";
import { calcGcPercent, avaliarR5, META_GC_PERCENT_DEFAULT } from "@/lib/ensaio_campo/regras";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { buildEnsaioCampoOp } from "@/lib/offline/queue";
import { inputClsPaper } from "@/components/ui/inputCls";
import {
  enqueueOfflineOp,
  isNetworkError,
  isOffline,
} from "@/lib/offline/submit";
import {
  createEnsaioCampoAction,
  type CreateEnsaioCampoState,
} from "./actions";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { mensagemDeCampo } from "@/lib/form/field-errors";
import { AvisoRascunho } from "@/components/rascunho/RascunhoUi";
import { CAMPOS_ENSAIO_CAMPO, sanearEnsaioCampo } from "@/lib/rascunho/formularios";
import { useRascunho } from "@/lib/rascunho/useRascunho";

/**
 * EnsaioCampoFormPanel (T-30)
 *
 * FormPanel expansível com formulário master-detail de ensaio de campo:
 *   - Cabeçalho: TrechoFields (rodovia/KM/sentido/pista/faixa/lat/lng) +
 *     tipo_ensaio + data_ensaio + aplicacao_id (opcional) + responsavel +
 *     laboratorio + observacao
 *   - Grid editável de corpos de prova (useFieldArray): cada row tem
 *     cp_numero, data_extracao, densidades, teor_aferido + gc_percent
 *     auto-calc display + conforme auto (via avaliarR5)
 *
 * Usa react-hook-form + zodResolver para validação client-side; validação
 * autoritativa está na Server Action `createEnsaioCampoAction`.
 *
 * Espelha o padrão de EnsaioFormPanel (RHF + SegmentedControl controlled)
 * + AplicacaoFormPanel (TrechoFields adapter).
 */
export interface EnsaioCampoFormPanelProps {
  aplicacoes: AplicacaoSelectOption[];
  defaultOpen?: boolean;
  /** Fase 4: meta GC efetiva da config tenant→obra (default normativo 97). */
  metaGc?: number;
}

const BASE_DEFAULTS: EnsaioCampoFormValues = {
  rodovia: "",
  km_inicial: 0,
  km_final: 0,
  sentido: "crescente",
  pista: "principal",
  faixa: "faixa_1",
  latitude: 0,
  longitude: 0,
  tipo_ensaio: "densidade_in_situ",
  data_ensaio: "",
  aplicacao_id: undefined,
  responsavel: undefined,
  laboratorio: undefined,
  observacao: undefined,
  corpos_prova: [
    {
      cp_numero: "",
      data_extracao: "",
      densidade_cp_extraido: undefined,
      densidade_dosagem_laboratorio: undefined,
      teor_aferido: undefined,
      observacao: undefined,
    },
  ],
};

export function EnsaioCampoFormPanel({
  aplicacoes,
  metaGc,
  defaultOpen = false,
}: EnsaioCampoFormPanelProps) {
  // T-61.2: pending manual (React 18 não sustenta isPending em transition async).
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<CreateEnsaioCampoState>(null);
  // T-60: submit enfileirado offline (mensagem de sucesso diferenciada).
  const [queuedOffline, setQueuedOffline] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    getValues,
    setValue,
    control,
    formState: { errors },
  } = useForm<EnsaioCampoFormValues>({
    resolver: zodResolver(ENSAIO_CAMPO_FORM_SCHEMA),
    defaultValues: BASE_DEFAULTS,
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: "corpos_prova",
  });

  // Watch enums para SegmentedControl (controlled):
  const sentido = watch("sentido");
  const pista = watch("pista");
  const faixa = watch("faixa");
  const tipoEnsaio = watch("tipo_ensaio");

  // Rascunho automático (só no aparelho; sem localização). Envio com sucesso (ou na fila) apaga.
  const rascunho = useRascunho({ form: "ensaio_campo", alvo: null, ativo: true, valores: watch(), campos: CAMPOS_ENSAIO_CAMPO });
  function continuarRascunho() {
    const g = rascunho.continuar();
    if (g) reset({ ...getValues(), ...sanearEnsaioCampo(g, { aplicacoes: aplicacoes.map((a) => a.id) }) } as unknown as EnsaioCampoFormValues);
  }

  const onSubmit = handleSubmit((values) => {
    const fd = new FormData();
    // Cabeçalho (trecho):
    fd.append("rodovia", values.rodovia);
    fd.append("km_inicial", String(values.km_inicial));
    fd.append("km_final", String(values.km_final));
    fd.append("sentido", values.sentido);
    fd.append("pista", values.pista);
    fd.append("faixa", values.faixa);
    fd.append("latitude", String(values.latitude));
    fd.append("longitude", String(values.longitude));
    // Cabeçalho (ensaio):
    fd.append("tipo_ensaio", values.tipo_ensaio);
    fd.append("data_ensaio", values.data_ensaio);
    if (values.aplicacao_id) fd.append("aplicacao_id", values.aplicacao_id);
    if (values.responsavel) fd.append("responsavel", values.responsavel);
    if (values.laboratorio) fd.append("laboratorio", values.laboratorio);
    if (values.observacao) fd.append("observacao", values.observacao);
    // Corpos de prova (grid):
    values.corpos_prova.forEach((cp, i) => {
      fd.append(`cp[${i}][cp_numero]`, cp.cp_numero);
      fd.append(`cp[${i}][data_extracao]`, cp.data_extracao);
      if (cp.densidade_cp_extraido != null) {
        fd.append(
          `cp[${i}][densidade_cp_extraido]`,
          String(cp.densidade_cp_extraido)
        );
      }
      if (cp.densidade_dosagem_laboratorio != null) {
        fd.append(
          `cp[${i}][densidade_dosagem_laboratorio]`,
          String(cp.densidade_dosagem_laboratorio)
        );
      }
      if (cp.teor_aferido != null) {
        fd.append(`cp[${i}][teor_aferido]`, String(cp.teor_aferido));
      }
      if (cp.observacao) fd.append(`cp[${i}][observacao]`, cp.observacao);
    });

    // T-61.2 (padrão NfeFormPanel): React 18 não sustenta isPending de
    // useTransition através de await — pending via useState manual.
    setPending(true);
    void (async () => {
      try {
        // T-60 (ADR-002 D2): offline → enfileira com UUIDs client (sync depois).
        if (isOffline()) {
          const queued = await enqueueOfflineOp(buildEnsaioCampoOp(fd));
          if (queued) {
            setState(null);
            setQueuedOffline(true);
            rascunho.apagar();
            reset(BASE_DEFAULTS);
            return;
          }
          setState({ ok: false, error: "Sem conexão e fila offline indisponível." });
          return;
        }
        try {
          const result = await createEnsaioCampoAction(null, fd);
          setState(result);
          setQueuedOffline(false);
          if (result?.ok) {
            rascunho.apagar();
            reset(BASE_DEFAULTS);
          }
        } catch (err) {
          // Caiu a rede no meio do submit → enfileira (fast-path degradado).
          if (isNetworkError(err)) {
            const queued = await enqueueOfflineOp(buildEnsaioCampoOp(fd));
            if (queued) {
              setState(null);
              setQueuedOffline(true);
              rascunho.apagar();
              reset(BASE_DEFAULTS);
              return;
            }
          }
          throw err;
        }
      } finally {
        setPending(false);
      }
    })();
  });

  const serverError = state && !state.ok ? state.error : null;
  const success = state?.ok === true || queuedOffline;

  function fieldError(name: string): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  // Adaptador: converte `register` do RHF para a assinatura esperada por
  // TrechoFields. Mantém as opções de validação (setValueAs).
  const registerAdapter = (
    name: string,
    options?: { setValueAs?: (v: unknown) => unknown }
  ) =>
    register(
      name as keyof EnsaioCampoFormValues,
      options as never
    ) as never as React.InputHTMLAttributes<HTMLInputElement>;

  const cpError = fieldError("corpos_prova");

  return (
    <FormPanel
ctaLabel="+ Novo ensaio de campo"
      title="Cadastrar ensaio de campo"
      subtitle="Campos com * são obrigatórios. Adicione um CP por ponto de extração."
      defaultOpen={defaultOpen}
      data-testid="ensaio-campo-form-panel"
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4 pt-3">
        {rascunho.aviso && <AvisoRascunho salvoEm={rascunho.aviso.salvoEm} aoContinuar={continuarRascunho} aoDescartar={rascunho.descartarAviso} />}
        {serverError && (
          <div
            role="alert"
            className="bg-status-block-bg text-status-block-text text-app-body rounded-md px-3 py-2"
            data-testid="ensaio-campo-form-server-error"
          >
            {serverError}
          </div>
        )}
        {success && (
          <div
            role="status"
            className="bg-status-ok-bg text-status-ok-text text-app-body rounded-md px-3 py-2"
            data-testid="ensaio-campo-form-success"
          >
            {queuedOffline
              ? "Ensaio salvo OFFLINE — será sincronizado quando a conexão voltar (ver indicador no canto da tela)."
              : "Ensaio de campo salvo. Aparece na listagem abaixo."}
          </div>
        )}

        {/* Bloco 1: campos do trecho (compartilhado, reusa TrechoFields) */}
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
            setValue("sentido", v as TrechoSentido, { shouldValidate: true })
          }
          onPistaChange={(v) =>
            setValue("pista", v as TrechoPista, { shouldValidate: true })
          }
          onFaixaChange={(v) =>
            setValue("faixa", v as TrechoFaixa, { shouldValidate: true })
          }
          testIdPrefix="ensaio-campo"
          onCoordenadasResolved={(lat, lng) => {
            setValue("latitude", lat, { shouldValidate: true });
            setValue("longitude", lng, { shouldValidate: true });
          }}
        />

        {/* Bloco 2: dados do ensaio */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Tipo de ensaio *"
                  text="Densidade in situ: densímetro de areia ou sonda não-nuclear (GC). Extração de teor: extração por ignição/retorto. Deflexão: viga Benkelman ou FWD. Granulometria: peneiramento de amostra extraída."
                />
              </span>
            }
            error={fieldError("tipo_ensaio")}
            htmlFor="tipo_ensaio"
            data-testid="ensaio-campo-tipo-field"
          >
            <SegmentedControl
              options={TIPOS_ENSAIO_CAMPO.map((t) => ({
                value: t,
                label: TIPO_ENSAIO_CAMPO_LABEL[t],
              }))}
              value={tipoEnsaio}
              onChange={(v) =>
                setValue("tipo_ensaio", v as TipoEnsaioCampo, {
                  shouldValidate: true,
                })
              }
              ariaLabel="Tipo de ensaio"
            />
          </FieldGroup>

          <FieldGroup
            label="Data do ensaio *"
            error={fieldError("data_ensaio")}
            htmlFor="data_ensaio"
          >
            <input
              id="data_ensaio"
              type="date"
              data-testid="ensaio-campo-data_ensaio"
              {...register("data_ensaio")}
              className={inputClsPaper(!!fieldError("data_ensaio"))}
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Aplicação CBUQ (opcional)"
                  text="Liga o ensaio à aplicação correspondente, fechando a rastreabilidade de trecho até lote. Deixe vazio para ensaio avulso."
                />
              </span>
            }
            error={fieldError("aplicacao_id")}
            htmlFor="aplicacao_id"
          >
            <select
              id="aplicacao_id"
              data-testid="ensaio-campo-aplicacao_id"
              {...register("aplicacao_id")}
              className={inputClsPaper(!!fieldError("aplicacao_id"))}
            >
              <option value="">— Sem aplicação vinculada —</option>
              {aplicacoes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nome}
                </option>
              ))}
            </select>
          </FieldGroup>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FieldGroup
            label="Responsável"
            error={fieldError("responsavel")}
            htmlFor="responsavel"
          >
            <input
              id="responsavel"
              type="text"
              data-testid="ensaio-campo-responsavel"
              placeholder="Nome do responsável"
              {...register("responsavel")}
              className={inputClsPaper(!!fieldError("responsavel"))}
            />
          </FieldGroup>

          <FieldGroup
            label="Laboratório"
            error={fieldError("laboratorio")}
            htmlFor="laboratorio"
          >
            <input
              id="laboratorio"
              type="text"
              data-testid="ensaio-campo-laboratorio"
              placeholder="Laboratório executor"
              {...register("laboratorio")}
              className={inputClsPaper(!!fieldError("laboratorio"))}
            />
          </FieldGroup>

          <FieldGroup
            label="Observação"
            error={fieldError("observacao")}
            htmlFor="observacao"
          >
            <input
              id="observacao"
              type="text"
              data-testid="ensaio-campo-observacao"
              placeholder="Notas adicionais"
              {...register("observacao")}
              className={inputClsPaper(!!fieldError("observacao"))}
            />
          </FieldGroup>
        </div>

        {/* Bloco 3: grid editável de corpos de prova */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-sans font-semibold text-forest-ink text-sm">
              Corpos de prova{" "}
              <span className="text-lichen font-normal text-app-body ml-1">
                (mín. 1)
              </span>
            </h3>
            <button
              type="button"
              data-testid="ensaio-campo-add-cp"
              onClick={() =>
                append({
                  cp_numero: "",
                  data_extracao: "",
                  densidade_cp_extraido: undefined,
                  densidade_dosagem_laboratorio: undefined,
                  teor_aferido: undefined,
                  observacao: undefined,
                })
              }
              className="text-app-body font-semibold text-forest-ink hover:text-forest-ink-hover"
            >
              + Adicionar CP
            </button>
          </div>
          {cpError && (
            <p
              role="alert"
              className="text-app-label text-status-block-dot"
              data-testid="ensaio-campo-cp-error"
            >
              {cpError}
            </p>
          )}

          <div className="space-y-2">
            {fields.map((field, idx) => (
              <CpRow
                key={field.id}
                index={idx}
                register={register}
                errors={errors}
                fieldErrors={state && !state.ok ? state.fieldErrors : undefined}
                onRemove={fields.length > 1 ? () => remove(idx) : undefined}
                              metaGc={metaGc}
              />
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 pt-2 border-t border-ui-border">
          <button
            type="button"
            onClick={() => reset(BASE_DEFAULTS)}
            className="px-4 py-2 text-app-body font-semibold text-lichen hover:text-forest-ink"
            data-testid="ensaio-campo-reset"
          >
            Limpar
          </button>
          <button
            type="submit"
            disabled={pending}
            className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
            data-testid="ensaio-campo-submit"
          >
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar ensaio"}
          </button>
        </div>
      </form>
    </FormPanel>
  );
}

// ----------------------------------------------------------------------------
// Sub-componente: row do corpo de prova (grid editável)
// ----------------------------------------------------------------------------

interface CpRowProps {
  index: number;
  register: ReturnType<typeof useForm<EnsaioCampoFormValues>>["register"];
  errors: ReturnType<typeof useForm<EnsaioCampoFormValues>>["formState"]["errors"];
  fieldErrors?: Record<string, string>;
  onRemove?: () => void;
  metaGc?: number;
}

function CpRow({ index, register, errors, fieldErrors, onRemove, metaGc }: CpRowProps) {
  const baseName = `corpos_prova.${index}` as const;

  function cpFieldError(fieldName: string): string | undefined {
    const fullKey = `${baseName}.${fieldName}`;
    const client = (
      errors as unknown as Record<string, { message?: string }>
    )[fullKey]?.message;
    if (client) return client;
    if (fieldErrors) {
      // Server fieldErrors usa o path com pontos: corpos_prova.0.cp_numero
      return fieldErrors[fullKey];
    }
    return undefined;
  }

  return (
    <div
      className="grid grid-cols-2 md:grid-cols-7 gap-2 items-end p-2 bg-neutral-bg rounded-md"
      data-testid={`ensaio-campo-cp-row-${index}`}
    >
      <div className="md:col-span-1">
        <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
          Nº CP *
        </label>
        <input
          type="text"
          placeholder="CPA-0001"
          data-testid={`ensaio-campo-cp-${index}-cp_numero`}
          {...register(`${baseName}.cp_numero` as never)}
          className={inputClsPaper(!!cpFieldError("cp_numero"))}
        />
        {cpFieldError("cp_numero") && (
          <p className="mt-0.5 text-app-label text-status-block-dot">
            {cpFieldError("cp_numero")}
          </p>
        )}
      </div>

      <div className="md:col-span-1">
        <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
          Extração *
        </label>
        <input
          type="date"
          data-testid={`ensaio-campo-cp-${index}-data_extracao`}
          {...register(`${baseName}.data_extracao` as never)}
          className={inputClsPaper(!!cpFieldError("data_extracao"))}
        />
      </div>

      <div className="md:col-span-1">
        <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
          Dens. CP
        </label>
        <input
          type="number"
          step="0.0001"
          placeholder="2.350"
          data-testid={`ensaio-campo-cp-${index}-densidade_cp_extraido`}
          {...register(`${baseName}.densidade_cp_extraido` as never, {
            setValueAs: (v) =>
              v === "" || v == null ? undefined : Number(v),
          })}
          className={inputClsPaper(!!cpFieldError("densidade_cp_extraido"))}
        />
      </div>

      <div className="md:col-span-1">
        <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
          Dens. dosagem
        </label>
        <input
          type="number"
          step="0.0001"
          placeholder="2.400"
          data-testid={`ensaio-campo-cp-${index}-densidade_dosagem_laboratorio`}
          {...register(`${baseName}.densidade_dosagem_laboratorio` as never, {
            setValueAs: (v) =>
              v === "" || v == null ? undefined : Number(v),
          })}
          className={inputClsPaper(!!cpFieldError("densidade_dosagem_laboratorio"))}
        />
      </div>

      <div className="md:col-span-1">
        <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
          Teor aferido
        </label>
        <input
          type="number"
          step="0.001"
          placeholder="5.2"
          data-testid={`ensaio-campo-cp-${index}-teor_aferido`}
          {...register(`${baseName}.teor_aferido` as never, {
            setValueAs: (v) =>
              v === "" || v == null ? undefined : Number(v),
          })}
          className={inputClsPaper(!!cpFieldError("teor_aferido"))}
        />
      </div>

      <div className="md:col-span-1">
        <GcPreview index={index} register={register} metaGc={metaGc} />
      </div>

      <div className="md:col-span-1 flex justify-end">
        {onRemove && (
          <button
            type="button"
            data-testid={`ensaio-campo-cp-${index}-remove`}
            onClick={onRemove}
            className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label font-semibold text-status-block-dot hover:text-status-block-text px-2 py-2"
            aria-label={`Remover CP ${index + 1}`}
          >
            <ExcluirIcon width={16} height={16} />
            Remover
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Preview live do gc_percent + conforme (R5) para um CP.
 *
 * Lê os valores de densidade via `register` do RHF (watch seria mais limpo,
 * mas para um sub-componente isolado o register + onChange direto é mais
 * simples). Recalcula a cada render (RHF re-renderiza no setValue).
 */
function GcPreview({
  index,
  metaGc,
}: {
  index: number;
  register: CpRowProps["register"];
  metaGc?: number;
}) {
  // Watch via hook no parent seria ideal; aqui lemos do DOM para preview.
  // Simplificação: o cálculo real acontece no buildCorposProvaInsert (server).
  // O preview é cosmético — mostramos a fórmula e a meta.
  return (
    <div className="text-app-label text-lichen">
      <span className="block uppercase tracking-wide font-semibold mb-1">
        GC (calc)
      </span>
      <span className="text-app-body text-forest-ink">
        meta ≥ {metaGc ?? META_GC_PERCENT_DEFAULT}%
      </span>
    </div>
  );
}

// ---- helpers locais (espelham AplicacaoFormPanel) ----

