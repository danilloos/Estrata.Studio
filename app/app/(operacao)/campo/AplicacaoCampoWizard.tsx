"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import clsx from "clsx";
import { CLASSE_ESPERA, esperaProps, useHidratado } from "@/lib/hooks/useHidratado";
import { TrechoFields, parseDecimalNumber } from "@/components/trecho/TrechoFields";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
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
import { PeriodoAplicacaoCampo } from "../aplicacoes/PeriodoAplicacaoCampo";
import { type UsinaOption } from "@/lib/usina/schema";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { useAplicacaoSubmit } from "@/lib/trecho/useAplicacaoSubmit";
import { mensagemDeCampo } from "@/lib/form/field-errors";
import { useAvisoGps } from "@/components/legal/AvisoGpsFiscal";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * AplicacaoCampoWizard (T-30) — registro de aplicação CBUQ em passos, para
 * o track de campo (375–768px).
 *
 * **Reusa 100% do backend/validação/fila offline já existentes**
 * (`AplicacaoFormPanel`, T-28/T-60) — a única coisa nova aqui é a
 * apresentação: DS §7.7/§8 pede "um passo por tela" + GPS automático +
 * exceção de fundo branco puro, nenhuma dessas 3 coisas fazia sentido na
 * densidade do form desktop original.
 *
 * **4 passos** (DS prompt "Campo — mobile offline" tinha 5, incluindo
 * foto — colapsado aqui: upload de foto já é online-only por decisão do
 * T-66 (`FotosCampoPanel`), então não cabe ANTES de a aplicação existir.
 * Ao salvar, redireciona para o detalhe onde a foto é anexada — sem
 * duplicar a lógica de upload):
 *   1. Trecho — rodovia/km/sentido/pista/faixa + GPS automático
 *   2. Lote — data, motivo, lote de origem, usina
 *   3. Medidas — espessura, área, massa, temperatura
 *   4. Revisar — observação + enviar
 */
export interface AplicacaoCampoWizardProps {
  lotes: { id: string; ticket: string; data_usinagem: string }[];
  usinas: UsinaOption[];
  /** T-272 F8: períodos de medição da obra (o campo "Período" depende do mês da data). */
  periodos?: readonly PeriodoOpcao[];
  loteIdInicial?: string;
}

const STEPS = ["Segmento", "Lote", "Medidas", "Revisar"] as const;

const STEP_FIELDS: Record<number, (keyof AplicacaoFormValues)[]> = {
  0: ["rodovia", "km_inicial", "km_final", "sentido", "pista", "faixa", "latitude", "longitude"],
  1: ["lote_id", "usina_id", "periodo_medicao_id", "data_aplicacao", "motivo_aplicacao"],
  2: ["espessura_mm", "area_m2", "quantidade_t", "temperatura_c"],
  3: ["observacao"],
};

export function AplicacaoCampoWizard({
  lotes,
  usinas,
  periodos = [],
  loteIdInicial,
}: AplicacaoCampoWizardProps) {
  const router = useRouter();
  const pronto = useHidratado();
  const [step, setStep] = useState(0);
  const [gpsStatus, setGpsStatus] = useState<"idle" | "buscando" | "erro">("idle");
  const { pending, state, queuedOffline, submit } = useAplicacaoSubmit();

  const {
    register,
    handleSubmit,
    trigger,
    watch,
    setValue,
    setError,
    getValues,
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
  const { avisoGps, antesDoGps } = useAvisoGps("campo");
  const faixa = watch("faixa");
  const motivo = watch("motivo_aplicacao");
  const values = watch();

  const registerAdapter = (
    name: string,
    options?: { setValueAs?: (v: unknown) => unknown }
  ) =>
    register(name as keyof AplicacaoFormValues, options as never) as never as React.InputHTMLAttributes<HTMLInputElement>;

  function fieldError(name: keyof AplicacaoFormValues): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  async function onAvancar() {
    const ok = await trigger(STEP_FIELDS[step]);
    if (!ok) return;
    // T-272 F8: mês com 2 ou mais períodos exige a escolha antes de seguir.
    if (
      step === 1 &&
      periodosCandidatos(periodos, getValues("data_aplicacao")).length >= 2 &&
      !getValues("periodo_medicao_id")
    ) {
      setError("periodo_medicao_id", { message: "Escolha o período desta aplicação." });
      return;
    }
    setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  function onVoltar() {
    setStep((s) => Math.max(s - 1, 0));
  }

  async function onUsarGpsAtual() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGpsStatus("erro");
      return;
    }
    setGpsStatus("buscando");
    await antesDoGps();
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setValue("latitude", pos.coords.latitude, { shouldValidate: true });
        setValue("longitude", pos.coords.longitude, { shouldValidate: true });
        setGpsStatus("idle");
      },
      () => setGpsStatus("erro"),
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  const enviando = useRef(false);
  const enviar = handleSubmit((vals) => {
    // T-272 F8 (D1): trava de envio duplo (o estado `pending` só vale no render seguinte).
    if (enviando.current) return;
    enviando.current = true;
    void (async () => {
      try {
        const result = await submit(vals);
        if (result.outcome === "created") {
          router.push(`/aplicacoes/${result.aplicacaoId}`);
        }
      } finally {
        enviando.current = false;
      }
    })();
  });
  // T-272 F8 (D1): só o passo de revisão envia; Enter nos outros passos apenas avança.
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    if (step !== STEPS.length - 1) {
      e.preventDefault();
      void onAvancar();
      return;
    }
    return enviar(e);
  };

  const serverError = state && !state.ok ? state.error : null;

  return (
    <div
      // T-30: exceção deliberada ao canvas parchment — sob sol direto o
      // creme perde contraste (DS §7.7). Fundo branco puro + tinta
      // forest reforçada, só neste track de campo.
      className="bg-white -mx-4 -mt-5 px-4 pt-5 pb-24 min-h-[70vh]"
      data-testid="aplicacao-campo-wizard"
    >
      {avisoGps}
      {/* Barra de progresso — passo atual */}
      <div className="flex items-center gap-1.5 mb-4" data-testid="wizard-progress">
        {STEPS.map((label, i) => (
          <div key={label} className="flex-1">
            <div
              className={clsx(
                "h-1.5 rounded-full transition-colors",
                i <= step ? "bg-forest-ink" : "bg-parchment"
              )}
            />
          </div>
        ))}
      </div>
      <p className="text-app-label font-mono uppercase tracking-wide text-lichen mb-4">
        Passo {step + 1} de {STEPS.length} · {STEPS[step]}
      </p>

      {queuedOffline && (
        <div
          role="status"
          className="bg-status-warn-bg text-status-warn-text text-app-body rounded-md px-3 py-2.5 mb-4"
          data-testid="wizard-queued-offline"
        >
          Aplicação salva OFFLINE — será sincronizada quando a conexão voltar.
          Fotos podem ser anexadas depois da sincronização, no detalhe da
          aplicação.
        </div>
      )}
      {serverError && (
        <div
          role="alert"
          className="bg-status-block-bg text-status-block-text text-app-body rounded-md px-3 py-2.5 mb-4"
          data-testid="wizard-server-error"
        >
          {serverError}
        </div>
      )}

      <form onSubmit={onSubmit} noValidate>
        {/* Passo 1: Trecho + GPS */}
        {step === 0 && (
          <div className="space-y-4" data-testid="wizard-step-trecho">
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
              onSentidoChange={(v) => setValue("sentido", v, { shouldValidate: true })}
              onPistaChange={(v) => setValue("pista", v, { shouldValidate: true })}
              onFaixaChange={(v) => setValue("faixa", v, { shouldValidate: true })}
            />
            <button
              type="button"
              onClick={onUsarGpsAtual}
              disabled={gpsStatus === "buscando"}
              {...esperaProps(pronto)}
              className={`w-full min-h-[56px] rounded-sm border border-forest-ink text-forest-ink font-bold text-[14px] disabled:opacity-60 ${CLASSE_ESPERA}`}
              data-testid="wizard-gps-button"
            >
              {gpsStatus === "buscando" ? "Obtendo localização…" : "Usar GPS atual"}
            </button>
            {gpsStatus === "erro" && (
              <p className="text-app-label text-status-block-dot" role="alert">
                Não foi possível obter a localização — preencha manualmente.
              </p>
            )}
          </div>
        )}

        {/* Passo 2: Lote */}
        {step === 1 && (
          <div className="space-y-4" data-testid="wizard-step-lote">
            <WizardField label="Data da aplicação *" error={fieldError("data_aplicacao")} htmlFor="w-data_aplicacao">
              <input
                id="w-data_aplicacao"
                type="date"
                data-testid="wizard-data_aplicacao"
                {...register("data_aplicacao")}
                className={wizardInputCls(!!fieldError("data_aplicacao"))}
              />
            </WizardField>

            {/* T-272 F8: período de medição do mês da data */}
            <PeriodoAplicacaoCampo
              periodos={periodos}
              data={values.data_aplicacao ?? ""}
              valor={values.periodo_medicao_id ?? ""}
              onChange={(id) => setValue("periodo_medicao_id", id, { shouldValidate: true })}
              error={fieldError("periodo_medicao_id")}
              inputClassName={wizardInputCls(!!fieldError("periodo_medicao_id"))}
              idPrefix="w-"
            />

            <WizardField label="Motivo da aplicação *" error={fieldError("motivo_aplicacao")} htmlFor="w-motivo">
              <SegmentedControl
                options={MOTIVOS_APLICACAO.map((m) => ({ value: m, label: MOTIVO_APLICACAO_LABEL[m] }))}
                value={motivo}
                onChange={(v) => setValue("motivo_aplicacao", v as MotivoAplicacao, { shouldValidate: true })}
                ariaLabel="Motivo da aplicação"
              />
            </WizardField>

            <WizardField label="Lote de origem" error={fieldError("lote_id")} htmlFor="w-lote_id">
              <select
                id="w-lote_id"
                data-testid="wizard-lote_id"
                defaultValue={loteIdInicial ?? ""}
                {...register("lote_id")}
                className={wizardInputCls(!!fieldError("lote_id"))}
              >
                <option value="">— Sem lote vinculado —</option>
                {lotes.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.ticket}
                  </option>
                ))}
              </select>
              {lotes.length === 0 && (
                <p data-testid="wizard-lote-ajuda" className="mt-1 text-app-label text-lichen">
                  {AJUDA_SEM_LOTE}
                </p>
              )}
            </WizardField>

            <WizardField label="Usina de origem" error={fieldError("usina_id")} htmlFor="w-usina_id">
              <select
                id="w-usina_id"
                data-testid="wizard-usina_id"
                defaultValue=""
                {...register("usina_id")}
                className={wizardInputCls(!!fieldError("usina_id"))}
              >
                <option value="">— Sem usina vinculada —</option>
                {usinas.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nome}
                  </option>
                ))}
              </select>
            </WizardField>
          </div>
        )}

        {/* Passo 3: Medidas */}
        {step === 2 && (
          <div className="space-y-4" data-testid="wizard-step-medidas">
            <WizardField label="Espessura (mm) *" error={fieldError("espessura_mm")} htmlFor="w-espessura">
              <input
                id="w-espessura"
                type="number"
                step="0.1"
                min={0}
                inputMode="decimal"
                placeholder="Ex.: 50"
                data-testid="wizard-espessura_mm"
                className={wizardInputCls(!!fieldError("espessura_mm"))}
                {...register("espessura_mm", { setValueAs: parseDecimalNumber })}
              />
            </WizardField>

            <WizardField label="Área (m²) *" error={fieldError("area_m2")} htmlFor="w-area">
              <input
                id="w-area"
                type="number"
                step="0.1"
                min={0}
                inputMode="decimal"
                placeholder="Ex.: 1240"
                data-testid="wizard-area_m2"
                className={wizardInputCls(!!fieldError("area_m2"))}
                {...register("area_m2", { setValueAs: parseDecimalNumber })}
              />
            </WizardField>

            <WizardField label="Massa aplicada (t) *" error={fieldError("quantidade_t")} htmlFor="w-massa">
              <input
                id="w-massa"
                type="number"
                step="0.01"
                min={0}
                inputMode="decimal"
                placeholder="Ex.: 145.5"
                data-testid="wizard-quantidade_t"
                className={wizardInputCls(!!fieldError("quantidade_t"))}
                {...register("quantidade_t", { setValueAs: parseDecimalNumber })}
              />
            </WizardField>

            <WizardField label="Temperatura (°C)" error={fieldError("temperatura_c")} htmlFor="w-temp">
              <input
                id="w-temp"
                type="number"
                step="0.1"
                inputMode="decimal"
                placeholder="Opcional — Ex.: 155"
                data-testid="wizard-temperatura_c"
                className={wizardInputCls(!!fieldError("temperatura_c"))}
                {...register("temperatura_c", { setValueAs: parseDecimalNumber })}
              />
            </WizardField>
          </div>
        )}

        {/* Passo 4: Revisar */}
        {step === 3 && (
          <div className="space-y-4" data-testid="wizard-step-revisar">
            <div className="rounded-sm border border-subtle p-3 space-y-1.5 text-[13px] text-forest-ink">
              <RevisarLinha label="Trecho" valor={`${values.rodovia || "—"} km ${values.km_inicial ?? "—"}–${values.km_final ?? "—"}`} />
              <RevisarLinha label="GPS" valor={values.latitude && values.longitude ? `${values.latitude}, ${values.longitude}` : "não capturado"} />
              <RevisarLinha label="Data" valor={values.data_aplicacao || "—"} />
              <RevisarLinha label="Espessura" valor={values.espessura_mm != null ? `${values.espessura_mm} mm` : "—"} />
              <RevisarLinha label="Área" valor={values.area_m2 != null ? `${values.area_m2} m²` : "—"} />
              <RevisarLinha label="Massa" valor={values.quantidade_t != null ? `${values.quantidade_t} t` : "—"} />
            </div>

            <WizardField label="Observação" error={fieldError("observacao")} htmlFor="w-obs">
              <textarea
                id="w-obs"
                rows={3}
                maxLength={2000}
                placeholder="Opcional — condições climáticas, anomalias, etc."
                data-testid="wizard-observacao"
                className={clsx(wizardInputCls(!!fieldError("observacao")), "resize-y")}
                {...register("observacao")}
              />
            </WizardField>

            <p className="text-app-label text-lichen">
              Fotos são anexadas depois de salvar, na tela de detalhe da aplicação.
            </p>
          </div>
        )}

        {/* Navegação — botões pílula largura total, fixados no rodapé visual */}
        <div className="flex items-center gap-3 mt-6">
          {step > 0 && (
            <button
              type="button"
              onClick={onVoltar}
              className="flex-1 min-h-[56px] rounded-sm border border-subtle text-forest-ink font-bold text-[14px]"
              data-testid="wizard-voltar"
            >
              Voltar
            </button>
          )}
          {step < STEPS.length - 1 ? (
            <button
              key="avancar"
              type="button"
              onClick={onAvancar}
              {...esperaProps(pronto)}
              className={`flex-1 min-h-[56px] rounded-sm bg-forest-ink text-parchment font-bold text-[14px] ${CLASSE_ESPERA}`}
              data-testid="wizard-avancar"
            >
              Avançar
            </button>
          ) : (
            <button
              key="salvar"
              type="submit"
              disabled={pending}
              className="flex-1 min-h-[56px] rounded-sm bg-forest-ink text-parchment font-bold text-[14px] disabled:opacity-60 inline-flex items-center justify-center gap-2"
              data-testid="wizard-enviar"
            >
              <SalvarIcon width={20} height={20} />
              {pending ? "Salvando…" : "Salvar aplicação"}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

// ----------------------------------------------------------------------------
// Sub-componentes
// ----------------------------------------------------------------------------

function WizardField({
  label,
  error,
  htmlFor,
  children,
}: {
  label: string;
  error?: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-label-sm uppercase tracking-[0.06em] font-semibold text-lichen mb-1.5">
        {label}
      </label>
      {children}
      {error && (
        <p role="alert" className="mt-1 text-app-label text-status-block-dot" data-error-for={htmlFor}>
          {error}
        </p>
      )}
    </div>
  );
}

function RevisarLinha({ label, valor }: { label: string; valor: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-lichen">{label}</span>
      <span className="font-mono tnum font-semibold">{valor}</span>
    </div>
  );
}

function wizardInputCls(hasError: boolean): string {
  return clsx(
    "block w-full min-h-[56px]",
    "bg-white border rounded-sm",
    "px-3 py-2 text-[16px] text-forest-ink",
    "placeholder:text-lichen",
    "focus:outline-hidden focus:ring-2 focus:ring-accent-500/30 focus:border-accent-500",
    "disabled:opacity-60",
    hasError ? "border-status-block-dot" : "border-subtle"
  );
}
