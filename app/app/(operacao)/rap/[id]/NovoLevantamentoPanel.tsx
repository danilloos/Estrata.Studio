"use client";

import { useRef, useState } from "react";
import { uuid } from "@/lib/offline/queue";
import { FieldGroup } from "@/components/ui/FieldGroup";
import { useForm, type Resolver } from "react-hook-form";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { Dropzone } from "@/components/ui/Dropzone";
import { inputClsPaper } from "@/components/ui/inputCls";
import { PILHA_CONTAMINACAO_OPTIONS } from "@/lib/pilha/schema";
import {
  LEVANTAMENTO_FORM_SCHEMA,
  FORMA_LEVANTAMENTO_OPTIONS,
  type LevantamentoFormValues,
} from "@/lib/levantamento_rap/schema";
import { zodResolver } from "@/lib/rhf/zodResolver";
import type { CriarLevantamentoState } from "../actions";
import type { AnexoUploadState } from "@/components/campo/FotosCampoPanel";
import { mensagemDeCampo } from "@/lib/form/field-errors";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * NovoLevantamentoPanel (T-113.B) — cubagem de pilha de RAP.
 *
 * Form flutuante (padrão de cadastro do sistema — nunca inline, memória
 * "Cadastro é flutuante sobre a listagem"): `<FormPanel>` colapsado por
 * padrão, acima do histórico de levantamentos no detalhe da pilha.
 *
 * Fluxo em 2 passos sob um único submit visível (padrão do resto do app —
 * T-66/T-110 sempre criam a entidade primeiro pra só então anexar foto, já
 * que `anexo.entidade_id` exige o id existir):
 *   1. `criarLevantamentoAction` grava data/volume/forma/contaminação.
 *   2. Em sucesso, sobe as fotos selecionadas (se houver) sequencialmente
 *      via `anexarFotoAction`, cada uma já com o `levantamento_id` novo.
 *
 * `observacao` fica sempre visível (não escondida atrás de um toggle) —
 * mostra o hint "obrigatória" só quando `contaminacao` ≠ "limpo" (o zod
 * `.refine` já barra o submit; a UI só espelha a regra pro usuário não
 * descobrir isso só no erro).
 */
export interface NovoLevantamentoPanelProps {
  pilhaId: string;
  criarLevantamentoAction: (
    prev: CriarLevantamentoState,
    formData: FormData
  ) => Promise<CriarLevantamentoState>;
  anexarFotoAction: (
    prev: AnexoUploadState,
    formData: FormData
  ) => Promise<AnexoUploadState>;
}

export function NovoLevantamentoPanel({
  pilhaId,
  criarLevantamentoAction,
  anexarFotoAction,
}: NovoLevantamentoPanelProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<CriarLevantamentoState>(null);
  const [fotos, setFotos] = useState<File[]>([]);
  const [erroFotos, setErroFotos] = useState<string | null>(null);
  const enviosRef = useRef(new WeakMap<File, string>());

  const {
    register,
    handleSubmit,
    watch,
    reset,
    formState: { errors },
  } = useForm<LevantamentoFormValues>({
    resolver: zodResolver(LEVANTAMENTO_FORM_SCHEMA) as Resolver<LevantamentoFormValues>,
    defaultValues: {
      data: "",
      volume_m3: undefined,
      densidade: undefined,
      forma_levantamento: undefined,
      contaminacao: undefined,
      observacao: "",
    },
  });

  const contaminacaoSelecionada = watch("contaminacao");
  const precisaObservacao = !!contaminacaoSelecionada && contaminacaoSelecionada !== "limpo";

  function fieldError(name: keyof LevantamentoFormValues): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  const onSubmit = handleSubmit((values) => {
    const fd = new FormData();
    fd.append("pilha_id", pilhaId);
    fd.append("data", values.data);
    fd.append("volume_m3", String(values.volume_m3));
    if (values.densidade) fd.append("densidade", String(values.densidade));
    fd.append("forma_levantamento", values.forma_levantamento);
    fd.append("contaminacao", values.contaminacao);
    if (values.observacao) fd.append("observacao", values.observacao);

    setPending(true);
    setErroFotos(null);
    void (async () => {
      try {
        const result = await criarLevantamentoAction(null, fd);
        setState(result);
        if (result?.ok) {
          let fotoFalhou = false;
          for (const file of fotos) {
            const fotoFd = new FormData();
            fotoFd.set("levantamento_id", result.levantamentoId);
            fotoFd.set("pilha_id", pilhaId);
            fotoFd.set("foto", file);
            // Um identificador por arquivo escolhido: reenviar o mesmo arquivo reaproveita o número (o servidor absorve).
            let envio = enviosRef.current.get(file);
            if (!envio) {
              envio = uuid();
              enviosRef.current.set(file, envio);
            }
            fotoFd.set("envio_id", envio);
            const fotoResult = await anexarFotoAction(null, fotoFd);
            if (!fotoResult?.ok) {
              fotoFalhou = true;
              setErroFotos(
                fotoResult && !fotoResult.ok && fotoResult.error
                  ? fotoResult.error
                  : "Falha ao anexar foto."
              );
              break;
            }
          }
          reset();
          router.refresh();
          // Levantamento já foi salvo mesmo se a foto falhar — só fecha o
          // painel (e limpa a seleção) quando não sobrou erro pra mostrar.
          if (!fotoFalhou) {
            setFotos([]);
            setOpen(false);
          }
        }
      } finally {
        setPending(false);
      }
    })();
  });

  const serverError = state && !state.ok ? state.error : null;

  return (
    <FormPanel
ctaLabel="+ Novo levantamento"
      title="Novo levantamento de volume"
      subtitle="Cubagem de campo — data, volume medido e método de medição."
      open={open}
      onOpenChange={setOpen}
      testId="novo-levantamento-panel"
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4 pt-3">
        {serverError && (
          <div
            role="alert"
            className="bg-status-block-bg text-status-block-text text-app-body rounded-md px-3 py-2"
            data-testid="novo-levantamento-server-error"
          >
            {serverError}
          </div>
        )}
        {erroFotos && (
          <div
            role="alert"
            className="bg-status-warn-bg text-status-warn-text text-app-body rounded-md px-3 py-2"
            data-testid="novo-levantamento-erro-fotos"
          >
            Levantamento salvo, mas {erroFotos.toLowerCase()}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <FieldGroup label="Data *" error={fieldError("data")} htmlFor="levantamento-data">
            <input
              id="levantamento-data"
              type="date"
              data-testid="levantamento-data"
              {...register("data")}
              className={inputClsPaper(!!fieldError("data"))}
            />
          </FieldGroup>

          <FieldGroup label="Volume (m³) *" error={fieldError("volume_m3")} htmlFor="levantamento-volume">
            <input
              id="levantamento-volume"
              type="number"
              step="0.001"
              min="0"
              data-testid="levantamento-volume"
              {...register("volume_m3", { valueAsNumber: true })}
              placeholder="Ex.: 850"
              className={inputClsPaper(!!fieldError("volume_m3"))}
            />
          </FieldGroup>

          <FieldGroup label="Densidade medida (t/m³)" error={fieldError("densidade")} htmlFor="levantamento-densidade">
            <input
              id="levantamento-densidade"
              type="number"
              step="0.001"
              min="0"
              inputMode="decimal"
              data-testid="levantamento-densidade"
              aria-describedby="levantamento-densidade-dica"
              {...register("densidade", { valueAsNumber: true })}
              className={inputClsPaper(!!fieldError("densidade"))}
            />
            <p id="levantamento-densidade-dica" className="text-app-label text-lichen mt-1">
              Sem medição, a massa usa a densidade da obra ou a da literatura.
            </p>
          </FieldGroup>

          <FieldGroup
            label="Forma de levantamento *"
            error={fieldError("forma_levantamento")}
            htmlFor="levantamento-forma"
          >
            <select
              id="levantamento-forma"
              data-testid="levantamento-forma"
              {...register("forma_levantamento")}
              className={inputClsPaper(!!fieldError("forma_levantamento"))}
            >
              <option value="">— Selecionar —</option>
              {FORMA_LEVANTAMENTO_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FieldGroup>

          <FieldGroup
            label="Há contaminação? *"
            error={fieldError("contaminacao")}
            htmlFor="levantamento-contaminacao"
          >
            <select
              id="levantamento-contaminacao"
              data-testid="levantamento-contaminacao"
              {...register("contaminacao")}
              className={inputClsPaper(!!fieldError("contaminacao"))}
            >
              <option value="">— Selecionar —</option>
              {PILHA_CONTAMINACAO_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </FieldGroup>

          <div className="sm:col-span-2">
            <FieldGroup
              label={precisaObservacao ? "Observação sobre a contaminação *" : "Observação"}
              error={fieldError("observacao")}
              htmlFor="levantamento-observacao"
            >
              <textarea
                id="levantamento-observacao"
                rows={3}
                data-testid="levantamento-observacao"
                {...register("observacao")}
                placeholder={
                  precisaObservacao
                    ? "Descreva a contaminação encontrada"
                    : "Notas adicionais (opcional)"
                }
                className={inputClsPaper(!!fieldError("observacao"))}
              />
            </FieldGroup>
          </div>

          <div className="sm:col-span-2">
            <span className="block text-label-sm font-semibold text-lichen mb-1.5">
              Fotos
            </span>
            <Dropzone
              accept="image/*"
              multiple
              onFiles={(files) => setFotos((prev) => [...prev, ...files])}
              hint="JPG/PNG até 8 MB — tire as fotos com a câmera e anexe aqui."
            />
            {fotos.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-2" data-testid="levantamento-fotos-selecionadas">
                {fotos.map((f, i) => (
                  <li
                    key={`${f.name}-${i}`}
                    className="text-app-label text-lichen bg-parchment rounded px-2 py-1"
                  >
                    {f.name}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-2 whitespace-nowrap"
            data-testid="novo-levantamento-salvar"
          >
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar levantamento"}
          </button>
        </div>
      </form>
    </FormPanel>
  );
}

