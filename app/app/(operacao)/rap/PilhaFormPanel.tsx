"use client";

import { useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { useForm, type Resolver } from "react-hook-form";
import clsx from "clsx";
import { FormPanel } from "@/components/ui/FormPanel";
import { TipBasic } from "@/components/ui/TipBasic";
import {
  PILHA_FORM_SCHEMA,
  PILHA_SENTIDO_OPTIONS,
  PILHA_CERCA_TELA_OPTIONS,
  PILHA_TIPO_ESTOQUE_OPTIONS,
  PILHA_CONTAMINACAO_OPTIONS,
  type PilhaFormValues,
} from "@/lib/pilha/schema";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { useGeoCaptura } from "@/lib/hooks/useGeoCaptura";
import type { UsinaOption } from "@/lib/usina/schema";
import { createPilhaAction, type CreatePilhaState } from "./actions";
import { MapsLinkInput } from "@/components/mapas/MapsLinkInput";

import { inputClsPaper } from "@/components/ui/inputCls";
import { mensagemDeCampo } from "@/lib/form/field-errors";
/**
 * PilhaFormPanel (T-19)
 *
 * FormPanel expansível acima do mapa + lista com formulário de cadastro de
 * Pilha de RAP. Usa react-hook-form + zodResolver para validação client-side
 * (UX: erros no blur), mas a validação autoritativa está na Server Action
 * `createPilhaAction` (que re-roda zod + RPC + DB constraints).
 *
 * Diferença vs NfeFormPanel (T-11):
 *   - Sem Dropzone (Pilha não tem anexo no cadastro básico T-19).
 *   - Sem selects de FK (ligante/fornecedor/local) — pilha é auto-contida.
 *   - Selects de ENUM (sentido, cerca_tela, tipo_estoque) vêm de constantes
 *     no `schema.ts` (não há tabela auxiliar).
 *   - lat/lng com refine coupling (ambos ou nenhum) — client + server validam.
 *   - obra_id é hidden input (preenchido pela action via cookie); aqui só
 *     aparece como string no FormData via `append` no submit.
 *
 * Fluxo de submit:
 *   1. handleSubmit (RHF+zod) valida no client
 *   2. Constrói FormData a partir dos values
 *   3. useTransition dispara createPilhaAction(null, formData)
 *   4. State local armazena retorno da action (success/error/pilhaId)
 *   5. Se ok: reset RHF + chama onCreated(pilhaId) para o workspace refetch
 */
export interface PilhaFormPanelProps {
  /** Controla estado aberto/fechado do FormPanel externamente (opcional). */
  defaultOpen?: boolean;
  /** Callback após sucesso — workspace faz router.refresh(). */
  onCreated?: (pilhaId: string) => void;
  /** Usinas da obra ativa — pilha pode ser avulsa na rodovia (sem usina) ou baia de uma usina (T-97). */
  usinas: UsinaOption[];
}

export function PilhaFormPanel({
  defaultOpen = false,
  onCreated,
  usinas,
}: PilhaFormPanelProps) {
  // T-61.2 (padrão NfeFormPanel): pending manual — React 18 não sustenta
  // isPending de useTransition através de await.
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<CreatePilhaState>(null);
  const capturarGeo = useGeoCaptura();

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<PilhaFormValues>({
    // Cast necessário: `.or(z.literal(""))` em z.enum alarga o input type
    // com "", que TS não aceita como form state. Runtime é consistente.
    resolver: zodResolver(PILHA_FORM_SCHEMA) as Resolver<PilhaFormValues>,
    defaultValues: {
      nome: "",
      usina_id: "",
      rodovia: "",
      km: "",
      municipio: "",
      sentido: undefined,
      cerca_tela: undefined,
      tipo_estoque: undefined,
      latitude: undefined,
      longitude: undefined,
      observacao: "",
      teor_cap_residual_percent: undefined,
      umidade_percent: undefined,
      finos_percent: undefined,
      contaminacao: undefined,
    },
  });

  const onSubmit = handleSubmit((values) => {
    const fd = new FormData();
    fd.append("nome", values.nome);
    if (values.usina_id) fd.append("usina_id", values.usina_id);
    if (values.rodovia) fd.append("rodovia", values.rodovia);
    if (values.km) fd.append("km", values.km);
    if (values.municipio) fd.append("municipio", values.municipio);
    if (values.sentido) fd.append("sentido", values.sentido);
    if (values.cerca_tela) fd.append("cerca_tela", values.cerca_tela);
    if (values.tipo_estoque) fd.append("tipo_estoque", values.tipo_estoque);
    if (typeof values.latitude === "number")
      fd.append("latitude", String(values.latitude));
    if (typeof values.longitude === "number")
      fd.append("longitude", String(values.longitude));
    if (values.observacao) fd.append("observacao", values.observacao);
    if (typeof values.teor_cap_residual_percent === "number")
      fd.append("teor_cap_residual_percent", String(values.teor_cap_residual_percent));
    if (typeof values.umidade_percent === "number")
      fd.append("umidade_percent", String(values.umidade_percent));
    if (typeof values.finos_percent === "number")
      fd.append("finos_percent", String(values.finos_percent));
    if (values.contaminacao) fd.append("contaminacao", values.contaminacao);

    setPending(true);
    void (async () => {
      try {
        const geo = await capturarGeo();
        if (geo.lat != null) fd.append("capturado_lat", String(geo.lat));
        if (geo.lng != null) fd.append("capturado_lng", String(geo.lng));

        const result = await createPilhaAction(null, fd);
        setState(result);
        if (result?.ok) {
          reset();
          onCreated?.(result.pilhaId);
        }
      } finally {
        setPending(false);
      }
    })();
  });

  const serverError = state && !state.ok ? state.error : null;
  const success = state?.ok ? true : false;

  // Field errors merged: client (RHF) primeiro; se vazio, server fieldErrors.
  function fieldError(name: keyof PilhaFormValues): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  return (
    <FormPanel
      title="Cadastrar nova pilha"
      ctaLabel="+ Nova pilha"
      subtitle="Os campos marcados com * são obrigatórios."
      defaultOpen={defaultOpen}
      data-testid="pilha-form-panel"
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4 pt-3">
        {serverError && (
          <div
            role="alert"
            className="bg-status-block-bg text-status-block-text text-app-body rounded-md px-3 py-2"
            data-testid="pilha-form-server-error"
          >
            {serverError}
          </div>
        )}
        {success && (
          <div
            role="status"
            className="bg-status-ok-bg text-status-ok-text text-app-body rounded-md px-3 py-2"
            data-testid="pilha-form-success"
          >
            Pilha cadastrada. Levantamentos podem ser adicionados no detalhe.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <FieldGroup
              label="Nome *"
              error={fieldError("nome")}
              htmlFor="nome"
            >
              <input
                id="nome"
                data-testid="pilha-nome"
                {...register("nome")}
                placeholder="Ex.: Pilha Norte KM 100"
                className={inputClsPaper(!!fieldError("nome"))}
              />
            </FieldGroup>
          </div>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Usina (baia)"
                  text="Selecione quando esta pilha for a baia de estoque de RAP dentro de uma usina. Deixe em branco pra pilha avulsa na rodovia."
                />
              </span>
            }
            error={fieldError("usina_id")}
            htmlFor="usina_id"
          >
            <select
              id="usina_id"
              data-testid="pilha-usina_id"
              defaultValue=""
              {...register("usina_id")}
              className={inputClsPaper(!!fieldError("usina_id"))}
            >
              <option value="">— Pilha avulsa (sem usina) —</option>
              {usinas.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nome}
                </option>
              ))}
            </select>
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Tipo de estoque"
                  text="Definitivo: pilha designada para armazenamento de longo prazo. Temporário: acúmulo operacional que será consumido ou removido em até 90 dias."
                />
              </span>
            }
            error={fieldError("tipo_estoque")}
            htmlFor="tipo_estoque"
          >
            <select
              id="tipo_estoque"
              data-testid="pilha-tipo_estoque"
              defaultValue=""
              {...register("tipo_estoque")}
              className={inputClsPaper(!!fieldError("tipo_estoque"))}
            >
              <option value="">— Selecionar —</option>
              {PILHA_TIPO_ESTOQUE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FieldGroup>

          <FieldGroup
            label="Rodovia"
            error={fieldError("rodovia")}
            htmlFor="rodovia"
          >
            <input
              id="rodovia"
              data-testid="pilha-rodovia"
              {...register("rodovia")}
              placeholder="Ex.: BR-116"
              className={inputClsPaper(!!fieldError("rodovia"))}
            />
          </FieldGroup>

          <FieldGroup label="KM" error={fieldError("km")} htmlFor="km">
            <input
              id="km"
              data-testid="pilha-km"
              {...register("km")}
              placeholder="Ex.: 100+200"
              className={inputClsPaper(!!fieldError("km"))}
            />
          </FieldGroup>

          <FieldGroup
            label="Município"
            error={fieldError("municipio")}
            htmlFor="municipio"
          >
            <input
              id="municipio"
              data-testid="pilha-municipio"
              {...register("municipio")}
              placeholder="Ex.: Curitiba"
              className={inputClsPaper(!!fieldError("municipio"))}
            />
          </FieldGroup>

          <FieldGroup
            label="Sentido"
            error={fieldError("sentido")}
            htmlFor="sentido"
          >
            <select
              id="sentido"
              data-testid="pilha-sentido"
              defaultValue=""
              {...register("sentido")}
              className={inputClsPaper(!!fieldError("sentido"))}
            >
              <option value="">— Selecionar —</option>
              {PILHA_SENTIDO_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FieldGroup>

          <FieldGroup
            label="Proteção (cerca/tela)"
            error={fieldError("cerca_tela")}
            htmlFor="cerca_tela"
          >
            <select
              id="cerca_tela"
              data-testid="pilha-cerca_tela"
              defaultValue=""
              {...register("cerca_tela")}
              className={inputClsPaper(!!fieldError("cerca_tela"))}
            >
              <option value="">— Selecionar —</option>
              {PILHA_CERCA_TELA_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FieldGroup>

          <div className="md:col-span-3">
            <MapsLinkInput
              onResolved={(lat, lng) => {
                // Só valida na 2ª chamada: o refine "ambos ou nenhum" roda
                // sobre o form state completo — validar após a 1ª deixaria
                // longitude ainda undefined e prenderia um erro falso na tela
                // (achado ao vivo: erro "ambos ou nenhum" sobrevivia mesmo com
                // os dois campos preenchidos).
                setValue("latitude", lat);
                setValue("longitude", lng, { shouldValidate: true });
              }}
            />
          </div>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Latitude"
                  text="Coordenada WGS84 decimal. Use negativo para Sul (ex.: -23.5). Obrigatória junto com longitude — ambos ou nenhum."
                />
              </span>
            }
            error={fieldError("latitude")}
            htmlFor="latitude"
          >
            <input
              id="latitude"
              type="number"
              step="0.000001"
              min="-90"
              max="90"
              data-testid="pilha-latitude"
              {...register("latitude", { valueAsNumber: true })}
              placeholder="Ex.: -23.5"
              className={inputClsPaper(!!fieldError("latitude"))}
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Longitude"
                  text="Coordenada WGS84 decimal. Use negativo para Oeste (ex.: -46.6). Obrigatória junto com latitude — ambos ou nenhum."
                />
              </span>
            }
            error={fieldError("longitude")}
            htmlFor="longitude"
          >
            <input
              id="longitude"
              type="number"
              step="0.000001"
              min="-180"
              max="180"
              data-testid="pilha-longitude"
              {...register("longitude", { valueAsNumber: true })}
              placeholder="Ex.: -46.6"
              className={inputClsPaper(!!fieldError("longitude"))}
            />
          </FieldGroup>

          {/* T-106 — qualidade do RAP */}
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Teor de CAP residual (%)"
                  text="Quanto de ligante ainda existe no material fresado. Entra como insumo da dosagem que reutiliza esta pilha."
                />
              </span>
            }
            error={fieldError("teor_cap_residual_percent")}
            htmlFor="teor_cap_residual_percent"
          >
            <input
              id="teor_cap_residual_percent"
              type="number"
              step="0.01"
              min="0"
              max="100"
              data-testid="pilha-teor_cap_residual_percent"
              {...register("teor_cap_residual_percent", { valueAsNumber: true })}
              placeholder="Ex.: 4.5"
              className={inputClsPaper(!!fieldError("teor_cap_residual_percent"))}
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Umidade (%)"
                  text="Umidade do RAP estocado. Afeta secagem e temperatura na usinagem."
                />
              </span>
            }
            error={fieldError("umidade_percent")}
            htmlFor="umidade_percent"
          >
            <input
              id="umidade_percent"
              type="number"
              step="0.01"
              min="0"
              max="100"
              data-testid="pilha-umidade_percent"
              {...register("umidade_percent", { valueAsNumber: true })}
              placeholder="Ex.: 3.2"
              className={inputClsPaper(!!fieldError("umidade_percent"))}
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Finos (%)"
                  text="Material passante na peneira #200 no RAP."
                />
              </span>
            }
            error={fieldError("finos_percent")}
            htmlFor="finos_percent"
          >
            <input
              id="finos_percent"
              type="number"
              step="0.01"
              min="0"
              max="100"
              data-testid="pilha-finos_percent"
              {...register("finos_percent", { valueAsNumber: true })}
              placeholder="Ex.: 6.0"
              className={inputClsPaper(!!fieldError("finos_percent"))}
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Contaminação"
                  text="Tipo de material estranho (solo, agregado não asfáltico) presente na pilha. Orgânica ou inorgânica coloca a pilha em atenção na listagem e no mapa."
                />
              </span>
            }
            error={fieldError("contaminacao")}
            htmlFor="contaminacao"
          >
            <select
              id="contaminacao"
              data-testid="pilha-contaminacao"
              defaultValue=""
              {...register("contaminacao")}
              className={inputClsPaper(!!fieldError("contaminacao"))}
            >
              <option value="">— Não medida —</option>
              {PILHA_CONTAMINACAO_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FieldGroup>

          <div className="md:col-span-3">
            <FieldGroup
              label="Observação"
              error={fieldError("observacao")}
              htmlFor="observacao"
            >
              <textarea
                id="observacao"
                rows={2}
                data-testid="pilha-observacao"
                {...register("observacao")}
                placeholder="Notas adicionais (opcional)"
                className={inputClsPaper(!!fieldError("observacao"))}
              />
            </FieldGroup>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            onClick={() => {
              reset();
              setState(null);
            }}
            disabled={pending}
            className="px-3 py-1.5 rounded-md text-app-body font-semibold text-lichen hover:text-forest-ink disabled:opacity-50"
            data-testid="pilha-reset"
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
            data-testid="pilha-submit"
          >
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar pilha"}
          </button>
        </div>
      </form>
    </FormPanel>
  );
}

// ---- helpers locais ----


