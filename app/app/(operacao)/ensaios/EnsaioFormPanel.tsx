"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useForm } from "react-hook-form";
import clsx from "clsx";
import { FormPanel } from "@/components/ui/FormPanel";
import { TipBasic } from "@/components/ui/TipBasic";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import {
  ENSAIO_ETAPAS,
  ENSAIO_ETAPA_LABEL,
  ENSAIO_FAMILIAS,
  ENSAIO_FAMILIA_LABEL,
  ENSAIO_PARECERES,
  ENSAIO_PARECER_LABEL,
  ENSAIO_REF_TIPOS,
  ENSAIO_REF_TIPO_LABEL,
  type EnsaioEtapa,
  type EnsaioFamilia,
  type EnsaioParecer,
  type EnsaioRefTipo,
} from "@/lib/ensaio/status";
import {
  ENSAIO_FORM_SCHEMA,
  type EnsaioFormValues,
  type EnsaioSelectOption,
} from "@/lib/ensaio/schema";
import { zodResolver } from "@/lib/rhf/zodResolver";
import {
  entriesByFamilia,
  findEntryByTipo,
  isTipoInCatalogForFamilia,
} from "@/lib/domain/ensaio_catalogo";
import { createEnsaioAction, type CreateEnsaioState } from "./actions";
import { StatusBadge } from "@/components/ui/StatusBadge";
import type { EquipamentoComTipos } from "@/lib/equipamento/queries";
import { inputClsPaper } from "@/components/ui/inputCls";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { RefValueField } from "./EnsaioRefValueField";
import { mensagemDeCampo } from "@/lib/form/field-errors";
import {
  computeCalibracaoStatus,
  calibracaoToBadgeStatus,
  CALIBRACAO_STATUS_LABEL,
} from "@/lib/equipamento/status";

/**
 * EnsaioFormPanel (T-23)
 *
 * FormPanel expansível acima da DataTable com formulário de cadastro de
 * ensaio. Usa react-hook-form + zodResolver para validação client-side, mas
 * a validação autoritativa está na Server Action `createEnsaioAction` (que
 * re-roda zod + DB constraints).
 *
 * Estrutura:
 *   - Familia (5 valores) + Etapa (3 valores)
 *   - ref_tipo (4 valores: lote/rodovia_km/projeto_dosagem/ficha) — alterna o
 *     input de referência entre `<select>` (lote/projeto_dosagem) e `<input>`
 *     (rodovia_km/ficha).
 *   - tipo (texto livre — catálogo T-29+ refina por familia) + norma (opcional)
 *   - resultado_valor (número OU string categórica) + resultado_unidade
 *   - data, responsavel, laboratorio
 *   - parecer (SegmentedControl 4 valores: aprovado/reprovado/em_curso/repetir)
 *
 * `familia`, `etapa`, `ref_tipo`, `parecer` são controlados via `watch` + setState
 * local porque o `SegmentedControl` é não-controlado pelo RHF (precisa de
 * `value`+`onChange` no padrão controlled).
 *
 * Visual: padrão de formulário em painel do `DESIGN.md`,
 * adaptado para os enums mais ricos da migration 0006 (spec T-22
 * original dizia 2 etapas + 2 pareceres; DB real tem 3 etapas + 4 pareceres).
 */
export interface EnsaioFormPanelProps {
  /** Lotes de usinagem da obra (status ≠ rascunho) para ref_tipo='lote'. */
  lotes: EnsaioSelectOption[];
  /** Projetos de dosagem ativos da concessão para ref_tipo='projeto_dosagem'. */
  projetosDosagem: EnsaioSelectOption[];
  /** T-71: estudos de solo/concreto ativos da concessão (ambiente de Estudo). */
  estudosSolo?: EnsaioSelectOption[];
  estudosConcreto?: EnsaioSelectOption[];
  /** T-127: pontos de coleta e amostras (domínio jazida) para a ponte ensaio↔camada. */
  pontosColeta?: EnsaioSelectOption[];
  amostras?: EnsaioSelectOption[];
  defaultOpen?: boolean;
  /**
   * Valores iniciais para pré-preencher o form (T-16.y deep-link addEnsaio).
   * Sobrepõe-se aos BASE_DEFAULTS. Útil para o form inline em `/lotes/[id]`
   * onde familia/etapa/tipo vêm da query string e ref_* são travados ao lote.
   */
  initialValues?: Partial<EnsaioFormValues>;
  /**
   * Quando true, esconde o SegmentedControl de ref_tipo + o RefValueField e
   * renderiza 3 `<input type="hidden">` no lugar (ref_tipo/ref_id/ref_label).
   * Usado pelo form inline em `/lotes/[id]` onde a referência é sempre o lote
   * da URL — não faz sentido o usuário trocar.
   */
  lockRef?: boolean;
  /** Texto do bloco travado (default: lote). T-193: camada de sondagem. */
  lockRefTexto?: string;
  /**
   * Callback disparado após insert com sucesso (recebe o ensaioId retornado
   * pela Server Action). `/ensaios` page (consumer canônico) não passa —
   * comportamento default é `reset()` + toast, sem redirect. O wrapper
   * `InlineEnsaioForm` passa `(id) => router.push(`/ensaios/${id}`)`.
   */
  onCreated?: (ensaioId: string) => void;
  /** T-69: equipamentos ativos + capacidades declaradas (filtrados client-side por `tipo`). */
  equipamentos?: EquipamentoComTipos[];
}

/**
 * Defaults canônicos do form. Extraídos como const modular para:
 *   1. poder ser sobrepostos por `initialValues` (T-16.y);
 *   2. documentar num único lugar quais campos o form tem.
 *
 * `parecer: undefined` é intencional — SegmentedControl não tem opção "vazio",
 * o zod requer um dos 4 valores quando o field é submetido.
 */
const BASE_DEFAULTS: EnsaioFormValues = {
  familia: "misturas_asfalticas",
  etapa: "usinagem",
  ref_tipo: "lote",
  ref_id: "",
  ref_label: "",
  tipo: "",
  norma: "",
  resultado_valor: "",
  resultado_unidade: "",
  parecer: undefined,
  responsavel: "",
  laboratorio: "",
  data: "",
};

export function EnsaioFormPanel({
  lotes,
  projetosDosagem,
  estudosSolo = [],
  estudosConcreto = [],
  pontosColeta = [],
  amostras = [],
  defaultOpen = false,
  initialValues,
  lockRef = false,
  lockRefTexto = "Ensaio vinculado a este lote.",
  onCreated,
  equipamentos = [],
}: EnsaioFormPanelProps) {
  // T-61.2 (padrão NfeFormPanel): pending manual — React 18 não sustenta
  // isPending de useTransition através de await.
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<CreateEnsaioState>(null);
  const [equipamentoIds, setEquipamentoIds] = useState<Set<string>>(new Set());
  const toggleEquipamento = (id: string) => {
    setEquipamentoIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<EnsaioFormValues>({
    resolver: zodResolver(ENSAIO_FORM_SCHEMA),
    defaultValues: {
      ...BASE_DEFAULTS,
      ...initialValues,
    },
  });

  // Watch enum/ref fields para alimentar os SegmentedControls (controlled).
  const familia = watch("familia");
  const etapa = watch("etapa");
  const refTipo = watch("ref_tipo");
  const parecer = watch("parecer");
  const tipo = watch("tipo");

  // T-25+: norma auto-fill a partir do catálogo canônico
  // (`lib/domain/ensaio_catalogo.ts`). Quando o usuário seleciona um tipo
  // catalogado, a norma é preenchida automaticamente — exceto se:
  //   1. o usuário já digitou manualmente na norma (dirty flag setada no
  //      `onChange` do input abaixo);
  //   2. `initialValues.norma` veio preenchido (path `lockRef=true` do
  //      T-16.y deep-link addEnsaio) — começa dirty pra não sobrescrever
  //      no mount.
  // A dirty flag é sticky: uma vez true, tipos subsequentes não
  // re-acionam o auto-fill. Resetar o form volta ao estado inicial.
  const normaDirtyRef = useRef(Boolean(initialValues?.norma));
  useEffect(() => {
    if (normaDirtyRef.current) return;
    const entry = findEntryByTipo(tipo);
    if (entry?.norma) {
      setValue("norma", entry.norma);
    }
  }, [tipo, setValue]);
  const tipoMismatch = !!tipo && !isTipoInCatalogForFamilia(tipo, familia);

  // T-69: equipamentos aptos ao tipo selecionado (capacidade declarada).
  // Sem tipo selecionado ainda, não mostra nada (evita lista gigante sem
  // filtro útil).
  const equipamentosAptos = tipo
    ? equipamentos.filter((eq) => eq.tipos_ensaio.includes(tipo))
    : [];
  const equipamentosVencidosSelecionados = equipamentosAptos.filter(
    (eq) =>
      equipamentoIds.has(eq.id) &&
      computeCalibracaoStatus(eq.data_validade) === "vencido"
  );

  const onSubmit = handleSubmit((values) => {
    const fd = new FormData();
    fd.append("familia", values.familia);
    fd.append("etapa", values.etapa);
    fd.append("ref_tipo", values.ref_tipo);
    if (values.ref_id) fd.append("ref_id", values.ref_id);
    if (values.ref_label) fd.append("ref_label", values.ref_label);
    fd.append("tipo", values.tipo);
    if (values.norma) fd.append("norma", values.norma);
    fd.append(
      "resultado_valor",
      typeof values.resultado_valor === "number"
        ? String(values.resultado_valor)
        : values.resultado_valor
    );
    if (values.resultado_unidade) fd.append("resultado_unidade", values.resultado_unidade);
    if (values.parecer) fd.append("parecer", values.parecer);
    if (values.responsavel) fd.append("responsavel", values.responsavel);
    if (values.laboratorio) fd.append("laboratorio", values.laboratorio);
    fd.append("data", values.data);
    for (const id of equipamentoIds) fd.append("equipamento_id", id);

    setPending(true);
    void (async () => {
      try {

        const result = await createEnsaioAction(null, fd);
        setState(result);
        if (result?.ok) {
          reset();
          // T-25+: reset do dirty-flag ao estado inicial (se initialValues
          // trouxe norma, volta a true; senão false) — espelha semântica do
          // mount e re-permite auto-fill na próxima seleção de tipo.
          normaDirtyRef.current = Boolean(initialValues?.norma);
          setEquipamentoIds(new Set());
          // T-16.y: redirect pós-create delegado ao caller via callback —
          // mantém o painel desacoplado de next/navigation (consumer
          // canônico /ensaios não passa onCreated, fica como antes).
          if (onCreated && result.ensaioId) onCreated(result.ensaioId);
        }
      } finally {
        setPending(false);
      }
    })();
  });

  const serverError = state && !state.ok ? state.error : null;
  const success = state?.ok ? true : false;

  function fieldError(name: keyof EnsaioFormValues): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  return (
    <FormPanel
ctaLabel="+ Novo ensaio"
      title="Cadastrar novo ensaio"
      subtitle="Os campos marcados com * são obrigatórios."
      defaultOpen={defaultOpen}
      data-testid="ensaio-form-panel"
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4 pt-3">
        {serverError && (
          <div
            role="alert"
            className="bg-status-block-bg text-status-block-text text-app-body rounded-md px-3 py-2"
            data-testid="ensaio-form-server-error"
          >
            {serverError}
          </div>
        )}
        {success && (
          <div
            role="status"
            className="bg-status-ok-bg text-status-ok-text text-app-body rounded-md px-3 py-2"
            data-testid="ensaio-form-success"
          >
            Ensaio salvo. Aparece na listagem abaixo.
          </div>
        )}

        {/* Linha 1: Familia + Etapa */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Família *"
                  text="Categoria técnica do ensaio. Filtra as sugestões de tipo no campo ao lado."
                />
              </span>
            }
            error={fieldError("familia")}
            htmlFor="familia"
            data-testid="ensaio-familia-field"
          >
            <SegmentedControl
              options={ENSAIO_FAMILIAS.map((f) => ({
                value: f,
                label: ENSAIO_FAMILIA_LABEL[f],
              }))}
              value={familia}
              onChange={(v) => setValue("familia", v as EnsaioFamilia, { shouldValidate: true })}
              ariaLabel="Família do ensaio"
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Etapa *"
                  text="Etapa do fluxo produtivo em que o ensaio foi realizado: Usinagem (na usina — teor de ligante, temperatura de mistura), Aplicação (em pista — compactação, densidade in-situ, espessura de camada) ou Laboratório (Marshall, Rice, CBR — corpos de prova extraídos)."
                />
              </span>
            }
            error={fieldError("etapa")}
            htmlFor="etapa"
            data-testid="ensaio-etapa-field"
          >
            <SegmentedControl
              options={ENSAIO_ETAPAS.map((e) => ({
                value: e,
                label: ENSAIO_ETAPA_LABEL[e],
              }))}
              value={etapa}
              onChange={(v) => setValue("etapa", v as EnsaioEtapa, { shouldValidate: true })}
              ariaLabel="Etapa do ensaio"
            />
          </FieldGroup>
        </div>

        {/* Linha 2: ref_tipo + referência dinâmica.
            T-16.y: quando lockRef=true (form inline em /lotes/[id]), a
            referência é travada ao lote da URL — escondemos o bloco inteiro
            e renderizamos 3 hidden inputs carregados por initialValues. */}
        {lockRef ? (
          <div
            data-testid="ensaio-ref-locked"
            className="bg-neutral-bg text-neutral-text-muted text-app-body rounded-md px-3 py-2"
          >
            {lockRefTexto}
            <input type="hidden" data-testid="ensaio-ref_tipo-hidden" {...register("ref_tipo")} />
            <input type="hidden" data-testid="ensaio-ref_id-hidden" {...register("ref_id")} />
            <input type="hidden" data-testid="ensaio-ref_label-hidden" {...register("ref_label")} />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FieldGroup
              label={
                <span className="inline-flex items-center gap-1">
                  <TipBasic
                    label="Tipo de referência *"
                    text="O que este ensaio está avaliando: um lote de usinagem, um ponto da rodovia, um projeto de dosagem ou uma ficha de ensaio. Ensaios de uma camada de sondagem são registrados a partir da página do furo."
                  />
                </span>
              }
              error={fieldError("ref_tipo")}
              htmlFor="ref_tipo"
              data-testid="ensaio-ref_tipo-field"
            >
              <SegmentedControl
                // "Camada de sondagem" só chega pelo deep-link travado da página do furo.
                options={ENSAIO_REF_TIPOS.filter((t) => t !== "sondagem_camada").map((t) => ({
                  value: t,
                  label: ENSAIO_REF_TIPO_LABEL[t],
                }))}
                value={refTipo}
                onChange={(v) => {
                  setValue("ref_tipo", v as EnsaioRefTipo, { shouldValidate: true });
                  // Reset ref_id/ref_label ao trocar tipo — referência antiga
                  // não se aplica ao novo tipo (evita mandar lote_id para
                  // rodovia_km, por exemplo).
                  setValue("ref_id", "");
                  setValue("ref_label", "");
                }}
                ariaLabel="Tipo de referência"
              />
            </FieldGroup>

            <RefValueField
              refTipo={refTipo}
              lotes={lotes}
              projetosDosagem={projetosDosagem}
              estudosSolo={estudosSolo}
              estudosConcreto={estudosConcreto}
              pontosColeta={pontosColeta}
              amostras={amostras}
              register={register}
              errorRefId={fieldError("ref_id")}
              errorRefLabel={fieldError("ref_label")}
            />
          </div>
        )}

        {/* Linha 3: tipo + norma */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Tipo de ensaio *"
                  text="Nome do ensaio. Escolher uma sugestão da lista preenche a norma automaticamente. Você também pode digitar um ensaio que não esteja no catálogo."
                />
              </span>
            }
            error={fieldError("tipo")}
            htmlFor="tipo"
          >
            <input
              id="tipo"
              data-testid="ensaio-tipo"
              list="ensaio-tipo-list"
              autoComplete="off"
              {...register("tipo")}
              placeholder="Ex.: teor_de_ligante"
              className={inputClsPaper(!!fieldError("tipo"))}
            />
            <datalist id="ensaio-tipo-list" data-testid="ensaio-tipo-list">
              {entriesByFamilia(familia).map((e) => (
                <option key={e.tipo_slug} value={e.tipo_slug}>
                  {e.label}
                </option>
              ))}
            </datalist>
            {tipoMismatch && (
              <p className="text-app-body text-attention" data-testid="ensaio-tipo-mismatch">
                Tipo não consta no catálogo da família selecionada — texto livre aceito.
              </p>
            )}
          </FieldGroup>

          <FieldGroup
            label="Norma / método"
            error={fieldError("norma")}
            htmlFor="norma"
          >
            <input
              id="norma"
              data-testid="ensaio-norma"
              {...register("norma", {
                onChange: () => {
                  normaDirtyRef.current = true;
                },
              })}
              placeholder="Opcional — Ex.: DNIT 041-ME"
              className={inputClsPaper(!!fieldError("norma"))}
            />
          </FieldGroup>
        </div>

        {/* Linha 4: resultado_valor + resultado_unidade + data */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Resultado *"
                  text="Resultado do ensaio. Número para medições (teor 5,2 / densidade 2,45) ou texto para pareceres (conforme, não conforme)."
                />
              </span>
            }
            error={fieldError("resultado_valor")}
            htmlFor="resultado_valor"
          >
            <input
              id="resultado_valor"
              data-testid="ensaio-resultado_valor"
              {...register("resultado_valor")}
              placeholder="Ex.: 5,2 ou conforme"
              className={inputClsPaper(!!fieldError("resultado_valor"))}
            />
          </FieldGroup>

          <FieldGroup
            label="Unidade"
            error={fieldError("resultado_unidade")}
            htmlFor="resultado_unidade"
          >
            <input
              id="resultado_unidade"
              data-testid="ensaio-resultado_unidade"
              {...register("resultado_unidade")}
              placeholder="Opcional — Ex.: %, °C, N, mm"
              className={inputClsPaper(!!fieldError("resultado_unidade"))}
              maxLength={20}
            />
          </FieldGroup>

          <FieldGroup
            label="Data do ensaio *"
            error={fieldError("data")}
            htmlFor="data"
          >
            <input
              id="data"
              type="datetime-local"
              data-testid="ensaio-data"
              {...register("data")}
              className={inputClsPaper(!!fieldError("data"))}
            />
          </FieldGroup>
        </div>

        {/* Linha 5: responsavel + laboratorio + parecer */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FieldGroup
            label="Responsável técnico"
            error={fieldError("responsavel")}
            htmlFor="responsavel"
          >
            <input
              id="responsavel"
              data-testid="ensaio-responsavel"
              {...register("responsavel")}
              placeholder="Opcional — Ex.: Bruna Ferraz"
              className={inputClsPaper(!!fieldError("responsavel"))}
            />
          </FieldGroup>

          <FieldGroup
            label="Laboratório responsável"
            error={fieldError("laboratorio")}
            htmlFor="laboratorio"
          >
            <input
              id="laboratorio"
              data-testid="ensaio-laboratorio"
              {...register("laboratorio")}
              placeholder="Opcional — Ex.: Laboratório Central"
              className={inputClsPaper(!!fieldError("laboratorio"))}
            />
          </FieldGroup>

          <FieldGroup
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Parecer"
                  text="Aprovado: resultado dentro da faixa da norma. Reprovado: fora da faixa. Em curso: ensaio iniciado, aguardando resultado. Repetir: precisa ser refeito por anomalia ou erro de execução."
                />
              </span>
            }
            error={fieldError("parecer")}
            htmlFor="parecer"
            data-testid="ensaio-parecer-field"
          >
            <SegmentedControl
              options={ENSAIO_PARECERES.map((p) => ({
                value: p,
                label: ENSAIO_PARECER_LABEL[p],
              }))}
              value={parecer ?? ""}
              onChange={(v) => {
                if (v === "") {
                  setValue("parecer", undefined, { shouldValidate: true });
                } else {
                  setValue("parecer", v as EnsaioParecer, { shouldValidate: true });
                }
              }}
              ariaLabel="Parecer de conformidade"
            />
          </FieldGroup>
        </div>

        {/* T-69: equipamento(s) usados neste ensaio — filtrados pelo tipo
            selecionado (capacidades declaradas em equipamento_tipo_ensaio).
            Vencido/a-vencer é AVISO, não bloqueia o submit (decisão fechada
            com o usuário). */}
        {equipamentosAptos.length > 0 && (
          <fieldset className="border border-subtle rounded-md p-4 space-y-2">
            <legend className="font-sans font-semibold text-forest-ink text-sm px-2">
              Equipamento(s) usado(s)
            </legend>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {equipamentosAptos.map((eq) => {
                const status = computeCalibracaoStatus(eq.data_validade);
                return (
                  <label
                    key={eq.id}
                    className="flex items-center gap-1.5 text-app-body text-forest-ink cursor-pointer"
                    data-testid={`ensaio-equipamento-${eq.id}`}
                  >
                    <input
                      type="checkbox"
                      checked={equipamentoIds.has(eq.id)}
                      onChange={() => toggleEquipamento(eq.id)}
                    />
                    <span className="font-mono">{eq.codigo}</span> {eq.descricao}
                    {status !== "valido" && status !== "sem_certificado" && (
                      <StatusBadge
                        status={calibracaoToBadgeStatus(status)}
                        label={CALIBRACAO_STATUS_LABEL[status]}
                        className="ml-1"
                      />
                    )}
                  </label>
                );
              })}
            </div>
            {equipamentosVencidosSelecionados.length > 0 && (
              <p
                className="text-app-label text-status-block-text bg-status-block-bg rounded px-2 py-1.5"
                role="alert"
                data-testid="ensaio-equipamento-vencido-alerta"
              >
                {equipamentosVencidosSelecionados.length === 1
                  ? "1 equipamento selecionado está com certificado vencido."
                  : `${equipamentosVencidosSelecionados.length} equipamentos selecionados estão com certificado vencido.`}{" "}
                O ensaio pode ser salvo mesmo assim.
              </p>
            )}
          </fieldset>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            onClick={() => {
              reset();
              // T-25+: reseta dirty-flag junto com reset() — mesma semântica
              // do mount (auto-fill volta a atuar se norma está vazia).
              normaDirtyRef.current = Boolean(initialValues?.norma);
              setState(null);
              setEquipamentoIds(new Set());
            }}
            disabled={pending}
            className="px-3 py-1.5 rounded-md text-app-body font-semibold text-lichen hover:text-forest-ink disabled:opacity-50"
            data-testid="ensaio-reset"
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
            data-testid="ensaio-submit"
          >
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar ensaio"}
          </button>
        </div>
      </form>
    </FormPanel>
  );
}
