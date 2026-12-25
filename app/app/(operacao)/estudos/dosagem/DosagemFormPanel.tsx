"use client";

import { useState } from "react";
import { ExcluirIcon, SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import { useForm, useFieldArray } from "react-hook-form";
import { FormPanel } from "@/components/ui/FormPanel";
import {
  DOSAGEM_FORM_SCHEMA,
  COMPONENTE_CLASSES,
  COMPONENTE_CLASSE_LABELS,
  MISTURA_TIPO_OPTIONS,
  teoresCalculados,
  somaPercentuais,
  type DosagemFormValues,
  type DosagemDetalhe,
  type ComponenteClasse,
} from "@/lib/projeto_dosagem/schema";
import type {
  LiganteCatalogoRow,
  MaterialPetreoRow,
} from "@/lib/insumo/schema";
import type { JazidaOption } from "@/lib/jazida/schema";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { inputClsPaper } from "@/components/ui/inputCls";
import { SERIE_031, ROTULO_031 } from "@/lib/domain/ficha_catalogo/FE20_teor_granul_marshall";
import { passanteParaRetida } from "@/lib/projeto_dosagem/curva";
import {
  criarDosagemAction,
  atualizarDosagemAction,
  type DosagemActionState,
} from "./actions";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { mensagemDeCampo } from "@/lib/form/field-errors";
import { dosagemSoLeitura } from "@/lib/projeto_dosagem/status";
import { AvisoRascunho, ConfirmarDescarte, IndicadorRascunho } from "@/components/rascunho/RascunhoUi";
import { CAMPOS_DOSAGEM, sanearDosagem } from "@/lib/rascunho/formularios";
import { useRascunho } from "@/lib/rascunho/useRascunho";

/**
 * DosagemFormPanel (T-98 item 5)
 *
 * FormPanel com o form mestre + grid editável de componentes
 * (useFieldArray, padrão ensaio_campo `cp[N][...]` / pavimento
 * `camada[N][...]` → aqui `comp[N][...]`).
 *
 *   - Mestre: numero, tipo_ligante, faixa, temperatura_alvo,
 *     mistura_tipo, ativo
 *   - Grid: classe + XOR (ligante OU material pétreo) + percentual +
 *     origem (jazida, opcional)
 *   - Teores live (soma/ligante/RAP) espelham o trigger do banco —
 *     a verdade persistida é recalculada por fn_dosagem_recalc_teores.
 *
 * Validação client via zodResolver; validação autoritativa está na
 * Server Action (mesmo schema).
 */
export interface DosagemFormPanelProps {
  ligantes: LiganteCatalogoRow[];
  materiaisPetreos: MaterialPetreoRow[];
  origens: JazidaOption[];
  /** Modo edição: pré-popula mestre + componentes e usa atualizarDosagemAction. */
  dosagem?: DosagemDetalhe;
  defaultOpen?: boolean;
  /** Estado controlado (T-165 f3): `/estudos` abre o cadastro por `?novo=dosagem`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

/**
 * Row "vazia" do grid: `percentual` é obrigatório no schema, mas no RHF a
 * célula nasce vazia (undefined) até o usuário digitar — cast único local.
 */
const EMPTY_COMP_ROW = {
  classe: "AGREGADO",
  ligante_id: undefined,
  material_petreo_id: undefined,
  percentual: undefined,
  origem_id: undefined,
} as unknown as DosagemFormValues["componentes"][number];

const BASE_DEFAULTS: DosagemFormValues = {
  numero: "",
  tipo_ligante: "",
  faixa: undefined,
  temperatura_alvo: undefined,
  mistura_tipo: undefined,
  ativo: true,
  componentes: [EMPTY_COMP_ROW],
  curva: {},
};

function defaultsFromDetalhe(d: DosagemDetalhe): DosagemFormValues {
  return {
    numero: d.numero,
    tipo_ligante: d.tipo_ligante,
    faixa: d.faixa ?? undefined,
    temperatura_alvo: d.temperatura_alvo ?? undefined,
    mistura_tipo: d.mistura_tipo ?? undefined,
    ativo: d.ativo,
    componentes: d.componentes.map((c) => ({
      classe: c.classe,
      ligante_id: c.ligante_id ?? undefined,
      material_petreo_id: c.material_petreo_id ?? undefined,
      percentual: c.percentual,
      origem_id: c.origem_id ?? undefined,
    })),
    curva: d.curva ?? {},
  };
}

/** Curva de projeto como texto dos campos (vírgula decimal). */
function curvaParaTexto(curva: DosagemFormValues["curva"]): Record<string, string> {
  return Object.fromEntries(Object.entries(curva ?? {}).map(([k, v]) => [k, String(v).replace(".", ",")]));
}

const numOrUndefined = (v: unknown) =>
  v === "" || v == null ? undefined : Number(v);

function fmt(n: number): string {
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 3 });
}

export function DosagemFormPanel({
  ligantes,
  materiaisPetreos,
  origens,
  dosagem,
  defaultOpen = false,
  open,
  onOpenChange,
}: DosagemFormPanelProps) {
  const isEdit = !!dosagem;
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<DosagemActionState>(null);

  const defaults = isEdit
    ? defaultsFromDetalhe(dosagem)
    : BASE_DEFAULTS;

  const {
    register,
    handleSubmit,
    watch,
    reset,
    control,
    formState: { errors },
  } = useForm<DosagemFormValues>({
    resolver: zodResolver(DOSAGEM_FORM_SCHEMA),
    defaultValues: defaults,
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: "componentes",
  });

  // Curva de projeto (T-245): fora do RHF — chaves como "200" viram índice de array no caminho do campo.
  const [curvaTxt, setCurvaTxt] = useState<Record<string, string>>(() => curvaParaTexto(defaults.curva));

  // Rascunho automático (só no aparelho). O painel é controlado aqui para o "Cancelar" poder fechá-lo; Esc,
  // clique fora e "X" só fecham (o rascunho fica). Dosagem aprovada/obsoleta é só leitura: sem rascunho.
  const [abertoInterno, setAbertoInterno] = useState(defaultOpen);
  const aberto = open ?? abertoInterno;
  const mudarAberto = (v: boolean) => {
    setAbertoInterno(v);
    onOpenChange?.(v);
  };
  const [confirmando, setConfirmando] = useState(false);
  const rascunho = useRascunho({
    form: "dosagem",
    alvo: dosagem?.id ?? null,
    ativo: aberto,
    habilitado: !dosagem || !dosagemSoLeitura(dosagem.status),
    valores: { ...watch(), curva: curvaTxt },
    campos: CAMPOS_DOSAGEM,
  });

  function continuarRascunho() {
    const guardado = rascunho.continuar();
    if (!guardado) return;
    const { curva, ...resto } = sanearDosagem(guardado, {
      ligantes: ligantes.map((l) => l.id),
      materiais: materiaisPetreos.map((m) => m.id),
      origens: origens.map((o) => o.id),
    });
    reset({ ...defaults, ...(resto as Partial<DosagemFormValues>) });
    if (curva) setCurvaTxt(curva as Record<string, string>);
  }

  function descartarTudo() {
    rascunho.apagar();
    reset(defaults);
    setCurvaTxt(curvaParaTexto(defaults.curva));
    mudarAberto(false);
  }

  const comps = watch("componentes") ?? [];
  const teores = teoresCalculados(
    comps.map((c) => ({
      classe: c?.classe ?? "",
      percentual: Number(c?.percentual ?? 0),
    }))
  );
  const soma = somaPercentuais(
    comps.map((c) => ({
      classe: c?.classe ?? "",
      percentual: Number(c?.percentual ?? 0),
    }))
  );

  const onSubmit = handleSubmit((values) => {
    const fd = new FormData();
    fd.append("numero", values.numero);
    fd.append("tipo_ligante", values.tipo_ligante);
    if (values.faixa) fd.append("faixa", values.faixa);
    if (values.temperatura_alvo != null) {
      fd.append("temperatura_alvo", String(values.temperatura_alvo));
    }
    if (values.mistura_tipo) fd.append("mistura_tipo", values.mistura_tipo);
    fd.append("ativo", String(values.ativo));
    if (isEdit && dosagem) fd.append("id", dosagem.id);
    values.componentes.forEach((c, i) => {
      fd.append(`comp[${i}][classe]`, c.classe);
      if (c.ligante_id) fd.append(`comp[${i}][ligante_id]`, c.ligante_id);
      if (c.material_petreo_id) {
        fd.append(`comp[${i}][material_petreo_id]`, c.material_petreo_id);
      }
      fd.append(`comp[${i}][percentual]`, String(c.percentual));
      if (c.origem_id) fd.append(`comp[${i}][origem_id]`, c.origem_id);
    });

    for (const peneira of SERIE_031) {
      const v = (curvaTxt[peneira] ?? "").trim();
      if (v !== "") fd.append(`curva[${peneira}]`, v);
    }

    setPending(true);
    void (async () => {
      try {
        const result = isEdit
          ? await atualizarDosagemAction(null, fd)
          : await criarDosagemAction(null, fd);
        setState(result);
        if (result?.ok) {
          rascunho.apagar();
          router.push(`/estudos/dosagem/${result.id}`);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  });

  const serverError = state && !state.ok ? state.error : null;
  const success = state?.ok === true;

  function fieldError(name: string): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  return (
    <FormPanel
ctaLabel={isEdit ? "Editar dosagem" : "+ Nova dosagem"}
      title={isEdit ? `Editar dosagem ${dosagem.numero}` : "Cadastrar dosagem CBUQ"}
      subtitle="Campos com * são obrigatórios. Teores de ligante/RAP são recalculados pelo banco a partir dos componentes."
      open={aberto}
      onOpenChange={mudarAberto}
      data-testid="dosagem-form-panel"
    >
      {rascunho.aviso && (
        <div className="pt-3">
          <AvisoRascunho salvoEm={rascunho.aviso.salvoEm} aoContinuar={continuarRascunho} aoDescartar={rascunho.descartarAviso} />
        </div>
      )}
      <ConfirmarDescarte open={confirmando} onOpenChange={setConfirmando} aoDescartar={descartarTudo} />
      <form onSubmit={onSubmit} noValidate className="space-y-4 pt-3">
        {serverError && (
          <div
            role="alert"
            className="bg-status-block-bg text-status-block-text text-app-body rounded-md px-3 py-2"
            data-testid="dosagem-form-server-error"
          >
            {serverError}
          </div>
        )}
        {success && (
          <div
            role="status"
            className="bg-status-ok-bg text-status-ok-text text-app-body rounded-md px-3 py-2"
            data-testid="dosagem-form-success"
          >
            Dosagem salva.
          </div>
        )}

        {/* Mestre */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FieldGroup
            label="Número *"
            error={fieldError("numero")}
            htmlFor="dosagem-numero"
          >
            <input
              id="dosagem-numero"
              type="text"
              placeholder="DOS-2026-001"
              data-testid="dosagem-input-numero"
              {...register("numero")}
              className={inputClsPaper(!!fieldError("numero"))}
            />
          </FieldGroup>

          <FieldGroup
            label="Tipo de ligante *"
            error={fieldError("tipo_ligante")}
            htmlFor="dosagem-tipo_ligante"
          >
            <input
              id="dosagem-tipo_ligante"
              type="text"
              placeholder="CAP 50/70"
              data-testid="dosagem-input-tipo_ligante"
              {...register("tipo_ligante")}
              className={inputClsPaper(!!fieldError("tipo_ligante"))}
            />
          </FieldGroup>

          <FieldGroup
            label="Faixa"
            error={fieldError("faixa")}
            htmlFor="dosagem-faixa"
          >
            <input
              id="dosagem-faixa"
              type="text"
              placeholder="B / C / IV-A"
              data-testid="dosagem-input-faixa"
              {...register("faixa")}
              className={inputClsPaper(!!fieldError("faixa"))}
            />
          </FieldGroup>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <FieldGroup
            label="Tipo de mistura"
            error={fieldError("mistura_tipo")}
            htmlFor="dosagem-mistura_tipo"
          >
            <select
              id="dosagem-mistura_tipo"
              data-testid="dosagem-input-mistura_tipo"
              {...register("mistura_tipo")}
              className={inputClsPaper(!!fieldError("mistura_tipo"))}
            >
              <option value="">— Selecione —</option>
              {MISTURA_TIPO_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FieldGroup>

          <FieldGroup
            label="Temperatura alvo (°C)"
            error={fieldError("temperatura_alvo")}
            htmlFor="dosagem-temperatura_alvo"
          >
            <input
              id="dosagem-temperatura_alvo"
              type="number"
              step="1"
              placeholder="155"
              data-testid="dosagem-input-temperatura_alvo"
              {...register("temperatura_alvo", {
                setValueAs: numOrUndefined,
              })}
              className={inputClsPaper(!!fieldError("temperatura_alvo"))}
            />
          </FieldGroup>

          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-app-body text-forest-ink">
              <input
                type="checkbox"
                data-testid="dosagem-input-ativo"
                {...register("ativo")}
                className="h-4 w-4 accent-(--accent)"
              />
              Dosagem ativa
            </label>
          </div>
        </div>

        {/* Grid de componentes */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-sans font-semibold text-forest-ink text-sm">
              Componentes do traço{" "}
              <span className="text-lichen font-normal text-app-body ml-1">
                (mín. 1)
              </span>
            </h3>
            <button
              type="button"
              data-testid="dosagem-comp-add"
              onClick={() => append({ ...EMPTY_COMP_ROW })}
              className="text-app-body font-semibold text-forest-ink hover:text-forest-ink-hover"
            >
              + Adicionar componente
            </button>
          </div>
          {fieldError("componentes") && (
            <p
              role="alert"
              className="text-app-label text-status-block-dot"
              data-testid="dosagem-comp-error"
            >
              {fieldError("componentes")}
            </p>
          )}

          <div className="space-y-2">
            {fields.map((field, idx) => (
              <CompRow
                key={field.id}
                index={idx}
                classe={(comps[idx]?.classe ?? "AGREGADO") as ComponenteClasse}
                ligantes={ligantes}
                materiaisPetreos={materiaisPetreos}
                origens={origens}
                register={register}
                errors={errors}
                serverFieldErrors={
                  state && !state.ok ? state.fieldErrors : undefined
                }
                onRemove={fields.length > 1 ? () => remove(idx) : undefined}
              />
            ))}
          </div>

          {/* Teores live (espelham fn_dosagem_recalc_teores) */}
          <p
            className="text-app-label text-lichen"
            data-testid="dosagem-teores-live"
          >
            Soma: {fmt(soma)}% · Ligante (CAP+Emulsão): {fmt(teores.teorLigante)}
            % · RAP: {fmt(teores.teorRap)}%
            {Math.abs(soma - 100) > 0.001 && soma > 0 && (
              <span className="text-status-block-dot ml-2">
                (a soma não fecha em 100%)
              </span>
            )}
          </p>
        </div>


        {/* Curva granulométrica de projeto (T-245, SPECS §Curva-Projeto) */}
        <div className="space-y-2" data-testid="dosagem-curva">
          <h3 className="text-app-label text-lichen">
            Curva granulométrica de projeto{" "}
            <span className="text-ui-mute">(% passante — série DNIT 031/2024-ES; a FE20 herda quando as 12 peneiras estão preenchidas)</span>
          </h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {SERIE_031.map((peneira) => {
              const txt = (curvaTxt[peneira] ?? "").trim();
              const n = Number(txt.replace(",", "."));
              const retida = txt !== "" && Number.isFinite(n) ? passanteParaRetida(n) : null;
              return (
                <label key={peneira} className="block text-app-label">
                  {ROTULO_031[peneira]}
                  <input
                    type="text"
                    inputMode="decimal"
                    value={curvaTxt[peneira] ?? ""}
                    onChange={(e) => setCurvaTxt((prev) => ({ ...prev, [peneira]: e.target.value }))}
                    className={inputClsPaper(!!fieldError(`curva.${peneira}`))}
                    data-testid={`dosagem-curva-${peneira}`}
                    aria-label={`Passante ${ROTULO_031[peneira]} (%)`}
                  />
                  <span className="text-ui-mute">{retida === null ? "retida —" : `retida ${fmt(retida)}%`}</span>
                  {fieldError(`curva.${peneira}`) && (
                    <span role="alert" className="block text-status-block-dot">{fieldError(`curva.${peneira}`)}</span>
                  )}
                </label>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-ui-border">
          <IndicadorRascunho salvoEm={rascunho.salvoEm} />
          <div className="ml-auto flex items-center gap-3">
          <button
            type="button"
            onClick={() => (rascunho.temAlgo() ? setConfirmando(true) : mudarAberto(false))}
            className="btn btn-outline btn-sm"
            data-testid="dosagem-btn-cancelar"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={pending}
            className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
            data-testid="dosagem-btn-salvar"
          >
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : isEdit ? "Salvar alterações" : "Salvar dosagem"}
          </button>
          </div>
        </div>
      </form>
    </FormPanel>
  );
}

// ----------------------------------------------------------------------------
// Sub-componente: row do componente (grid editável)
// ----------------------------------------------------------------------------

interface CompRowProps {
  index: number;
  classe: ComponenteClasse;
  ligantes: LiganteCatalogoRow[];
  materiaisPetreos: MaterialPetreoRow[];
  origens: JazidaOption[];
  register: ReturnType<typeof useForm<DosagemFormValues>>["register"];
  errors: ReturnType<typeof useForm<DosagemFormValues>>["formState"]["errors"];
  serverFieldErrors?: Record<string, string>;
  onRemove?: () => void;
}

function CompRow({
  index,
  classe,
  ligantes,
  materiaisPetreos,
  origens,
  register,
  errors,
  serverFieldErrors,
  onRemove,
}: CompRowProps) {
  const baseName = `componentes.${index}`;
  const isLigante = classe === "CAP" || classe === "EMULSAO";

  function rowError(fieldName: string): string | undefined {
    // client (RHF aninhado): errors.componentes[index].field
    const arr = errors.componentes as
      | { [k: string]: { message?: string } }[]
      | undefined;
    const client = arr?.[index]?.[fieldName]?.message;
    if (client) return client;
    // server (path com pontos): componentes.0.ligante_id
    if (serverFieldErrors) {
      return serverFieldErrors[`${baseName}.${fieldName}`];
    }
    return undefined;
  }

  return (
    <div
      className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end p-2 bg-neutral-bg rounded-md"
      data-testid={`dosagem-comp-row-${index}`}
    >
      <div className="md:col-span-1">
        <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
          Classe *
        </label>
        <select
          data-testid={`dosagem-comp-${index}-classe`}
          {...register(`${baseName}.classe` as never)}
          className={inputClsPaper(!!rowError("classe"))}
        >
          {COMPONENTE_CLASSES.map((c) => (
            <option key={c} value={c}>
              {COMPONENTE_CLASSE_LABELS[c]}
            </option>
          ))}
        </select>
      </div>

      {isLigante ? (
        <div className="md:col-span-1">
          <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
            Ligante *
          </label>
          <select
            data-testid={`dosagem-comp-${index}-ligante_id`}
            {...register(`${baseName}.ligante_id` as never)}
            className={inputClsPaper(!!rowError("ligante_id"))}
          >
            <option value="">— Selecione —</option>
            {ligantes.map((l) => (
              <option key={l.id} value={l.id}>
                {l.nome}
              </option>
            ))}
          </select>
          {rowError("ligante_id") && (
            <p className="mt-0.5 text-app-label text-status-block-dot">
              {rowError("ligante_id")}
            </p>
          )}
        </div>
      ) : (
        <div className="md:col-span-1">
          <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
            Material pétreo *
          </label>
          <select
            data-testid={`dosagem-comp-${index}-material_petreo_id`}
            {...register(`${baseName}.material_petreo_id` as never)}
            className={inputClsPaper(!!rowError("material_petreo_id"))}
          >
            <option value="">— Selecione —</option>
            {materiaisPetreos.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </select>
          {rowError("material_petreo_id") && (
            <p className="mt-0.5 text-app-label text-status-block-dot">
              {rowError("material_petreo_id")}
            </p>
          )}
        </div>
      )}

      <div className="md:col-span-1">
        <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
          Percentual *
        </label>
        <input
          type="number"
          step="0.001"
          placeholder="94.5"
          data-testid={`dosagem-comp-${index}-percentual`}
          {...register(`${baseName}.percentual` as never, {
            setValueAs: numOrUndefined,
          })}
          className={inputClsPaper(!!rowError("percentual"))}
        />
        {rowError("percentual") && (
          <p className="mt-0.5 text-app-label text-status-block-dot">
            {rowError("percentual")}
          </p>
        )}
      </div>

      <div className="md:col-span-1">
        <label className="block text-app-label uppercase tracking-wide font-semibold text-lichen mb-1">
          Origem (jazida)
        </label>
        <select
          data-testid={`dosagem-comp-${index}-origem_id`}
          {...register(`${baseName}.origem_id` as never)}
          className={inputClsPaper(!!rowError("origem_id"))}
        >
          <option value="">— Sem origem —</option>
          {origens.map((o) => (
            <option key={o.id} value={o.id}>
              {o.codigo} · {o.nome_curto}
            </option>
          ))}
        </select>
      </div>

      <div className="md:col-span-1 flex justify-end">
        {onRemove && (
          <button
            type="button"
            data-testid={`dosagem-comp-${index}-remove`}
            onClick={onRemove}
            className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label font-semibold text-status-block-dot hover:text-status-block-text px-2 py-2"
            aria-label={`Remover componente ${index + 1}`}
          >
            <ExcluirIcon width={16} height={16} />
            Remover
          </button>
        )}
      </div>
    </div>
  );
}

// ---- helpers locais (espelham EnsaioCampoFormPanel) ----

