"use client";

import { useEffect, useRef } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useForm } from "react-hook-form";
import clsx from "clsx";
import { FormPanel } from "@/components/ui/FormPanel";
import { TipBasic } from "@/components/ui/TipBasic";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { TrechoFields, parseDecimalNumber } from "@/components/trecho/TrechoFields";
import {
  MOTIVOS_APLICACAO,
  MOTIVO_APLICACAO_LABEL,
  type MotivoAplicacao,
} from "@/lib/trecho/status";
import {
  AJUDA_SEM_LOTE,
  APLICACAO_FORM_SCHEMA,
  periodosCandidatos,
  type AplicacaoFormValues,
  type PeriodoOpcao,
} from "@/lib/trecho/aplicacao/schema";
import { PeriodoAplicacaoCampo } from "./PeriodoAplicacaoCampo";
import { type UsinaOption } from "@/lib/usina/schema";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { useAplicacaoSubmit } from "@/lib/trecho/useAplicacaoSubmit";
import { FieldGroup } from "@/components/ui/FieldGroup";

import { inputClsPaper } from "@/components/ui/inputCls";
import { mensagemDeCampo } from "@/lib/form/field-errors";
import { AvisoRascunho } from "@/components/rascunho/RascunhoUi";
import { CAMPOS_APLICACAO, sanearAplicacao } from "@/lib/rascunho/formularios";
import { useRascunho } from "@/lib/rascunho/useRascunho";
/**
 * AplicacaoFormPanel (T-28)
 *
 * FormPanel expansível para cadastrar aplicação CBUQ. Estrutura:
 *   1. TrechoFields compartilhado (rodovia, KM, sentido, pista, faixa, lat, lng)
 *   2. Linha específica T-28:
 *        - data_aplicacao (date)
 *        - motivo_aplicacao (SegmentedControl 3 valores)
 *        - lote_id (select opcional — lotes não-rascunho da obra)
 *        - usina_id (select opcional — usinas ativas da obra)
 *        - espessura_mm / area_m2 / quantidade_t (números > 0)
 *        - temperatura_c (opcional)
 *        - observacao (textarea opcional)
 *
 * 2 inserts sequenciais via createAplicacaoAction:
 *   trecho → aplicacao_cbuq (sem RPC; sem transação distribuída).
 */
export interface AplicacaoFormPanelProps {
  lotes: { id: string; ticket: string; data_usinagem: string }[];
  usinas: UsinaOption[];
  defaultOpen?: boolean;
  /** T-66: lote pré-selecionado (scan QR em /campo → /aplicacoes?loteId=). */
  loteIdInicial?: string;
  /** T-272 F8: períodos de medição da obra (o campo "Período" depende do mês da data). */
  periodos?: readonly PeriodoOpcao[];
}

export function AplicacaoFormPanel({
  lotes,
  usinas,
  periodos = [],
  defaultOpen = false,
  loteIdInicial,
}: AplicacaoFormPanelProps) {
  const { pending, state, queuedOffline, submit, resetState } = useAplicacaoSubmit();

  const {
    register,
    handleSubmit,
    reset,
    watch,
    getValues,
    setValue,
    setError,
    formState: { errors },
  } = useForm<AplicacaoFormValues>({
    resolver: zodResolver(APLICACAO_FORM_SCHEMA),
    defaultValues: {
      rodovia: "",
      km_inicial: undefined,
      km_final: undefined,
      sentido: "crescente",
      pista: "principal",
      faixa: "faixa_1",
      latitude: undefined,
      longitude: undefined,
      lote_id: loteIdInicial ?? "",
      usina_id: "",
      periodo_medicao_id: "",
      data_aplicacao: "",
      motivo_aplicacao: "manutencao_corretiva",
      espessura_mm: undefined,
      area_m2: undefined,
      quantidade_t: undefined,
      temperatura_c: undefined,
      observacao: "",
    } as Partial<AplicacaoFormValues>,
  });

  const sentido = watch("sentido");
  const pista = watch("pista");
  const faixa = watch("faixa");
  const motivo = watch("motivo_aplicacao");
  const dataAplicacao = watch("data_aplicacao") ?? "";
  const periodoEscolhido = watch("periodo_medicao_id") ?? "";

  // Rascunho automático (só no aparelho; sem localização nem chave de envio). Envio com sucesso apaga.
  const rascunho = useRascunho({ form: "aplicacao", alvo: null, ativo: true, valores: watch(), campos: CAMPOS_APLICACAO });
  function continuarRascunho() {
    const g = rascunho.continuar();
    if (g) reset({ ...getValues(), ...sanearAplicacao(g, { lotes: lotes.map((l) => l.id), usinas: usinas.map((u) => u.id), periodos: periodos.map((p) => p.id) }) } as Partial<AplicacaoFormValues>);
  }

  const onSubmit = handleSubmit((values) => {
    // T-272 F8: mês com 2 ou mais períodos exige a escolha (o banco também recusa; aqui evita a ida e volta).
    if (periodosCandidatos(periodos, values.data_aplicacao).length >= 2 && !values.periodo_medicao_id) {
      setError("periodo_medicao_id", { message: "Escolha o período desta aplicação." });
      return;
    }
    void (async () => {
      const result = await submit(values);
      if (result.outcome === "created" || result.outcome === "queued_offline") {
        rascunho.apagar();
        reset();
      }
    })();
  });

  const serverError = state && !state.ok ? state.error : null;
  const success = state?.ok === true || queuedOffline;

  // T-272 F8 (D2): o painel é mais alto que a janela; sem o foco o erro ficava fora da tela.
  const erroRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (serverError) erroRef.current?.focus();
  }, [state, serverError]);

  function fieldError(name: keyof AplicacaoFormValues): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  // Adaptador: converte `register` do RHF para a assinatura esperada por
  // TrechoFields. Mantém as opções de validação (setValueAs).
  const registerAdapter = (
    name: string,
    options?: { setValueAs?: (v: unknown) => unknown }
  ) =>
    register(name as keyof AplicacaoFormValues, options as never) as never as React.InputHTMLAttributes<HTMLInputElement>;

  return (
    <FormPanel
ctaLabel="+ Nova aplicação"
      title="Cadastrar nova aplicação"
      subtitle="Os campos marcados com * são obrigatórios."
      defaultOpen={defaultOpen}
      data-testid="aplicacao-form-panel"
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4 pt-3">
        {rascunho.aviso && <AvisoRascunho salvoEm={rascunho.aviso.salvoEm} aoContinuar={continuarRascunho} aoDescartar={rascunho.descartarAviso} />}
        {serverError && (
          <div
            ref={erroRef}
            tabIndex={-1}
            role="alert"
            className="bg-status-block-bg text-status-block-text text-app-body rounded-md px-3 py-2 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-status-block-dot"
            data-testid="aplicacao-form-server-error"
          >
            {serverError}
          </div>
        )}
        {success && (
          <div
            role="status"
            className="bg-status-ok-bg text-status-ok-text text-app-body rounded-md px-3 py-2"
            data-testid="aplicacao-form-success"
          >
            {queuedOffline
              ? "Aplicação salva OFFLINE — será sincronizada quando a conexão voltar (ver indicador no canto da tela)."
              : "Aplicação salva. Aparece no mapa e na listagem."}
          </div>
        )}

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
          onCoordenadasResolved={(lat, lng) => {
            setValue("latitude", lat, { shouldValidate: true });
            setValue("longitude", lng, { shouldValidate: true });
          }}
        />

        {/* Bloco 2: dados específicos da aplicação */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FieldGroup
            label="Data da aplicação *"
            error={fieldError("data_aplicacao")}
            htmlFor="data_aplicacao"
          >
            <input
              id="data_aplicacao"
              type="date"
              data-testid="aplicacao-data_aplicacao"
              {...register("data_aplicacao")}
              className={inputClsPaper(!!fieldError("data_aplicacao"))}
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Motivo da aplicação *"
                  text="Manutenção corretiva: reparo de falhas e buracos pontuais. Conservação especial: intervenção planejada para preservar o pavimento. Ampliação de capacidade: aumento de faixas."
                />
              </span>
            }
            error={fieldError("motivo_aplicacao")}
            htmlFor="motivo_aplicacao"
            data-testid="aplicacao-motivo-field"
          >
            <SegmentedControl
              options={MOTIVOS_APLICACAO.map((m) => ({
                value: m,
                label: MOTIVO_APLICACAO_LABEL[m],
              }))}
              value={motivo}
              onChange={(v) =>
                setValue("motivo_aplicacao", v as MotivoAplicacao, {
                  shouldValidate: true,
                })
              }
              ariaLabel="Motivo da aplicação"
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Lote de origem"
                  text="Qual lote foi aplicado neste trecho. Vincular fecha a rastreabilidade de projeto até pista. A lista traz só lotes já produzidos."
                />
              </span>
            }
            error={fieldError("lote_id")}
            htmlFor="lote_id"
          >
            <select
              id="lote_id"
              data-testid="aplicacao-lote_id"
              defaultValue=""
              {...register("lote_id")}
              className={inputClsPaper(!!fieldError("lote_id"))}
            >
              <option value="">— Sem lote vinculado —</option>
              {lotes.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.ticket}
                </option>
              ))}
            </select>
            {lotes.length === 0 && (
              <p data-testid="aplicacao-lote-ajuda" className="mt-1 text-app-label text-lichen">
                {AJUDA_SEM_LOTE}
              </p>
            )}
          </FieldGroup>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Usina de origem"
                  text="Usina que produziu o CBUQ. Permite filtrar o mapa por usina."
                />
              </span>
            }
            error={fieldError("usina_id")}
            htmlFor="usina_id"
          >
            <select
              id="usina_id"
              data-testid="aplicacao-usina_id"
              defaultValue=""
              {...register("usina_id")}
              className={inputClsPaper(!!fieldError("usina_id"))}
            >
              <option value="">— Sem usina vinculada —</option>
              {usinas.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome}
                </option>
              ))}
              {usinas.length === 0 && (
                <option value="" disabled>
                  Nenhuma usina ativa nesta obra
                </option>
              )}
            </select>
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Temperatura (°C)"
                  text="Temperatura da mistura na hora de aplicar. Faixa típica: 140 a 170 °C. Deixe vazio se não foi medido."
                />
              </span>
            }
            error={fieldError("temperatura_c")}
            htmlFor="temperatura_c"
          >
            <input
              id="temperatura_c"
              type="number"
              step="0.1"
              inputMode="decimal"
              data-testid="aplicacao-temperatura_c"
              placeholder="Opcional — Ex.: 155"
              className={inputClsPaper(!!fieldError("temperatura_c"))}
              {...register("temperatura_c", {
                setValueAs: parseDecimalNumber,
              })}
            />
          </FieldGroup>
        </div>

        {/* T-272 F8: período de medição do mês da data */}
        <PeriodoAplicacaoCampo
          periodos={periodos}
          data={dataAplicacao}
          valor={periodoEscolhido}
          onChange={(id) => setValue("periodo_medicao_id", id, { shouldValidate: true })}
          error={fieldError("periodo_medicao_id")}
          inputClassName={inputClsPaper(!!fieldError("periodo_medicao_id"))}
        />

        {/* Bloco 3: quantidades físicas */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Espessura (mm) *"
                  text="Espessura da camada aplicada. Valores comuns: 50 mm em capa, 70 a 100 mm em base. Define a intensidade da cor no mapa de calor."
                />
              </span>
            }
            error={fieldError("espessura_mm")}
            htmlFor="espessura_mm"
          >
            <input
              id="espessura_mm"
              type="number"
              step="0.1"
              min={0}
              inputMode="decimal"
              data-testid="aplicacao-espessura_mm"
              placeholder="Ex.: 50"
              className={inputClsPaper(!!fieldError("espessura_mm"))}
              {...register("espessura_mm", {
                setValueAs: parseDecimalNumber,
              })}
            />
          </FieldGroup>

          <FieldGroup
            label="Área (m²) *"
            error={fieldError("area_m2")}
            htmlFor="area_m2"
          >
            <input
              id="area_m2"
              type="number"
              step="0.1"
              min={0}
              inputMode="decimal"
              data-testid="aplicacao-area_m2"
              placeholder="Ex.: 1240"
              className={inputClsPaper(!!fieldError("area_m2"))}
              {...register("area_m2", {
                setValueAs: parseDecimalNumber,
              })}
            />
          </FieldGroup>

          <FieldGroup
            label="Massa aplicada (t) *"
            error={fieldError("quantidade_t")}
            htmlFor="quantidade_t"
          >
            <input
              id="quantidade_t"
              type="number"
              step="0.01"
              min={0}
              inputMode="decimal"
              data-testid="aplicacao-quantidade_t"
              placeholder="Ex.: 145.5"
              className={inputClsPaper(!!fieldError("quantidade_t"))}
              {...register("quantidade_t", {
                setValueAs: parseDecimalNumber,
              })}
            />
          </FieldGroup>
        </div>

        {/* Bloco 4: observação */}
        <FieldGroup
          label="Observação"
          error={fieldError("observacao")}
          htmlFor="observacao"
        >
          <textarea
            id="observacao"
            rows={2}
            maxLength={2000}
            data-testid="aplicacao-observacao"
            placeholder="Opcional — condições climáticas, anomalias, etc."
            className={clsx(
              inputClsPaper(!!fieldError("observacao")),
              "resize-y min-h-[60px]"
            )}
            {...register("observacao")}
          />
        </FieldGroup>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            onClick={() => {
              reset();
              resetState();
            }}
            disabled={pending}
            className="px-3 py-1.5 rounded-md text-app-body font-semibold text-lichen hover:text-forest-ink disabled:opacity-50"
            data-testid="aplicacao-reset"
          >
            Limpar
          </button>
          <button
            type="submit"
            disabled={pending}
            className={clsx(
              "px-4 py-1.5 rounded-md text-app-body font-semibold",
              "bg-forest-ink hover:bg-forest-ink-hover text-parchment",
              "transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
              "inline-flex items-center gap-2 whitespace-nowrap"
            )}
            data-testid="aplicacao-submit"
          >
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar aplicação"}
          </button>
        </div>
      </form>
    </FormPanel>
  );
}

// ---- sub-componentes ----

