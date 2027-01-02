"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useForm } from "react-hook-form";
import clsx from "clsx";
import { FormPanel } from "@/components/ui/FormPanel";
import { Dropzone } from "@/components/ui/Dropzone";
import { TipBasic } from "@/components/ui/TipBasic";
import { passaDoQueFalta } from "@/lib/domain/ligante/pedido";
import { formatNumeroPtBr } from "@/lib/form/parse-form-value";
import type { PedidoEmAberto } from "@/lib/ligante_conta/schema";
import {
  AVISO_CAMINHAO_SEM_NOTA,
  NFE_FORM_SCHEMA,
  avisoQuantidadeAcima,
  msgSemPedidoEmAberto,
  rotuloPedidoNota,
  type NfeFormValues,
} from "@/lib/nfe/schema";
import { zodResolver } from "@/lib/rhf/zodResolver";
import { createNfeAction, type CreateNfeState } from "./actions";
import { mensagemDeCampo } from "@/lib/form/field-errors";

/**
 * NfeFormPanel (T-11)
 *
 * FormPanel expansível acima da DataTable com formulário de cadastro de
 * NF-e. Usa react-hook-form + zodResolver para validação client-side
 * (UX: erros no blur), mas a validação autoritativa está na Server Action
 * `createNfeAction` (que re-roda zod + DB constraints).
 *
 * Fluxo de submit:
 *   1. handleSubmit (RHF+zod) valida no client
 *   2. Constrói FormData a partir dos values + File do Dropzone
 *   3. createNfeAction(null, formData) disparada com `pending` (useState)
 *      controlado manualmente — não useTransition: React 18 não sustenta
 *      isPending através de `await` dentro do callback (só React 19).
 *   4. State local armazena retorno da action (success/error/nfId)
 *   5. Se ok: reset RHF + limpa File + mostra mensagem
 *
 * A nota se liga a um pedido em aberto: a pessoa escolhe o fornecedor (só os
 * homologados para ligante) e o pedido dele; usina e ligante vêm do pedido e
 * aparecem só para leitura. Quantidade acima do que falta avisa e não bloqueia.
 *
 * Props: listas de options vindas da page.tsx (server-side, já filtradas
 * por RLS).
 */
export interface NfeFormPanelProps {
  /** Só fornecedores homologados para ligante. */
  fornecedores: { id: string; nome: string; cnpj?: string | null }[];
  /** Pedidos em aberto da obra; a tela mostra os do fornecedor escolhido. */
  pedidos: PedidoEmAberto[];
  /** Frase da falha ao ler os pedidos: aparece no lugar da escolha do pedido. */
  pedidosErro?: string;
  locais: { id: string; nome: string }[];
  /** T-104: tanques ativos da obra — filtrados client-side pela usina e o ligante do pedido escolhido. */
  tanques?: { id: string; codigo: string; usina_id: string; ligante_id: string }[];
  /** Controla estado aberto/fechado do FormPanel externamente (opcional). */
  defaultOpen?: boolean;
}

export function NfeFormPanel({
  fornecedores,
  pedidos,
  pedidosErro,
  locais,
  tanques = [],
  defaultOpen = false,
}: NfeFormPanelProps) {
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<CreateNfeState>(null);
  const [file, setFile] = useState<File | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<NfeFormValues>({
    resolver: zodResolver(NFE_FORM_SCHEMA),
    defaultValues: {
      numero: "",
      data_nf: "",
      pedido_id: "",
      quantidade_t: undefined,
      fornecedor_id: "",
      local_entrega_id: "",
      tanque_id: "",
      data_chegada: "",
      ensaios: "",
      observacao: "",
    },
  });

  // Pedidos do fornecedor escolhido; um só já vem escolhido, vários a pessoa escolhe.
  const fornecedorSelecionado = watch("fornecedor_id");
  const pedidoSelecionadoId = watch("pedido_id");
  const quantidade = watch("quantidade_t");
  const pedidosDoFornecedor = pedidos.filter((p) => p.fornecedorId === fornecedorSelecionado);
  const pedido = pedidosDoFornecedor.find((p) => p.id === pedidoSelecionadoId);
  const fornecedorNome = fornecedores.find((f) => f.id === fornecedorSelecionado)?.nome;

  // Trocar o fornecedor refaz a escolha do pedido (depois de as opções novas estarem na tela).
  useEffect(() => {
    const lista = pedidos.filter((p) => p.fornecedorId === fornecedorSelecionado);
    setValue("pedido_id", lista.length === 1 ? lista[0].id : "");
    setValue("tanque_id", "");
    // `pedidos` fica fora das dependências de propósito: a lista nova da página não deve desfazer a escolha da pessoa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fornecedorSelecionado, setValue]);

  // T-104: tanque só faz sentido depois de escolher o pedido (usina e ligante dele).
  const tanquesDisponiveis = pedido
    ? tanques.filter((t) => t.usina_id === pedido.usinaId && t.ligante_id === pedido.liganteId)
    : [];

  const acimaDoPedido = pedido && Number.isFinite(quantidade) && quantidade > 0 && passaDoQueFalta(quantidade, pedido.faltaT);

  const onSubmit = handleSubmit((values) => {
    const fd = new FormData();
    fd.append("numero", values.numero);
    fd.append("data_nf", values.data_nf);
    fd.append("pedido_id", values.pedido_id);
    fd.append("fornecedor_id", values.fornecedor_id);
    fd.append("quantidade_t", String(values.quantidade_t));
    if (values.local_entrega_id)
      fd.append("local_entrega_id", values.local_entrega_id);
    if (values.tanque_id) fd.append("tanque_id", values.tanque_id);
    if (values.data_chegada) fd.append("data_chegada", values.data_chegada);
    if (values.valor_unitario !== undefined)
      fd.append("valor_unitario", String(values.valor_unitario));
    if (values.ensaios) fd.append("ensaios", values.ensaios);
    if (values.observacao) fd.append("observacao", values.observacao);
    if (file) fd.append("anexo", file);

    setPending(true);
    createNfeAction(null, fd)
      .then((result) => {
        setState(result);
        if (result?.ok) {
          reset();
          setFile(null);
        }
      })
      .finally(() => setPending(false));
  });

  const serverError = state && !state.ok ? state.error : null;
  const success = state?.ok ? true : false;

  // Field errors merged: client (RHF) primeiro; se vazio, server fieldErrors.
  function fieldError(name: keyof NfeFormValues): string | undefined {
    return mensagemDeCampo(errors, state, name as string);
  }

  return (
    <FormPanel
ctaLabel="+ Nova NF-e"
      title="Cadastrar nova NF-e"
      subtitle="Os campos marcados com * são obrigatórios."
      defaultOpen={defaultOpen}
      data-testid="nfe-form-panel"
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4 pt-3">
        {serverError && (
          <div
            role="alert"
            className="bg-status-block-bg text-status-block-text text-body-sm rounded-md px-3 py-2"
            data-testid="nfe-form-server-error"
          >
            {serverError}
          </div>
        )}
        {success && (
          <div
            role="status"
            className="bg-status-ok-bg text-status-ok-text text-body-sm rounded-md px-3 py-2"
            data-testid="nfe-form-success"
          >
            NF-e salva como rascunho. Anexos podem ser adicionados no detalhe.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Field
            label="Número *"
            error={fieldError("numero")}
            htmlFor="numero"
          >
            <input
              id="numero"
              data-testid="nfe-numero"
              {...register("numero")}
              placeholder="Ex.: 000.123.456"
              className={inputCls(!!fieldError("numero"))}
            />
          </Field>

          <Field
            label="Data da NF-e *"
            error={fieldError("data_nf")}
            htmlFor="data_nf"
          >
            <input
              id="data_nf"
              type="date"
              data-testid="nfe-data_nf"
              {...register("data_nf")}
              className={inputCls(!!fieldError("data_nf"))}
            />
          </Field>

          <Field
            label="Fornecedor *"
            error={fieldError("fornecedor_id")}
            htmlFor="fornecedor_id"
          >
            <select
              id="fornecedor_id"
              data-testid="nfe-fornecedor_id"
              defaultValue=""
              {...register("fornecedor_id")}
              className={inputCls(!!fieldError("fornecedor_id"))}
            >
              <option value="">— Selecionar —</option>
              {fornecedores.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.nome}
                  {f.cnpj ? ` (${f.cnpj})` : ""}
                </option>
              ))}
            </select>
          </Field>

          <Field
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Pedido *"
                  text="A nota se liga a um pedido de ligante em aberto do fornecedor. A usina e o ligante vêm do pedido. Sem pedido em aberto, a nota não grava."
                />
              </span>
            }
            error={fieldError("pedido_id")}
            htmlFor="pedido_id"
          >
            <select
              id="pedido_id"
              data-testid="nfe-pedido_id"
              defaultValue=""
              disabled={pedidosDoFornecedor.length === 0}
              {...register("pedido_id", {
                onChange: () => setValue("tanque_id", ""),
              })}
              className={inputCls(!!fieldError("pedido_id"))}
            >
              <option value="">— Selecionar —</option>
              {pedidosDoFornecedor.map((p) => (
                <option key={p.id} value={p.id}>
                  {rotuloPedidoNota(p)}
                </option>
              ))}
            </select>
          </Field>

          {pedidosErro ? (
            <p
              role="alert"
              className="md:col-span-3 text-body-sm text-status-block-text"
              data-testid="nfe-pedidos-erro"
            >
              {pedidosErro}
            </p>
          ) : (
            fornecedorSelecionado &&
            pedidosDoFornecedor.length === 0 && (
              <p
                role="status"
                className="md:col-span-3 text-body-sm text-status-warn-text"
                data-testid="nfe-sem-pedido"
              >
                {msgSemPedidoEmAberto(fornecedorNome ?? "")}
              </p>
            )
          )}

          {pedido && (
            <>
              <p className="text-body-sm text-forest-ink">
                <span className="block text-label-sm font-semibold text-lichen mb-1.5">Usina</span>
                <span data-testid="nfe-usina">{pedido.usinaNome}</span>
              </p>
              <p className="text-body-sm text-forest-ink">
                <span className="block text-label-sm font-semibold text-lichen mb-1.5">Ligante</span>
                <span data-testid="nfe-ligante">{pedido.liganteNome}</span>
              </p>
              {pedido.aCaminhoSemNota && (
                <p
                  role="status"
                  className="md:col-span-3 text-body-sm text-status-warn-text"
                  data-testid="nfe-aviso-caminhao"
                >
                  {AVISO_CAMINHAO_SEM_NOTA}
                </p>
              )}
            </>
          )}

          <Field
            label="Quantidade (t) *"
            error={fieldError("quantidade_t")}
            htmlFor="quantidade_t"
          >
            <input
              id="quantidade_t"
              type="number"
              step="0.001"
              min="0"
              data-testid="nfe-quantidade_t"
              {...register("quantidade_t", { valueAsNumber: true })}
              placeholder="Ex.: 19,200"
              className={inputCls(!!fieldError("quantidade_t"))}
            />
            {pedido && acimaDoPedido && (
              <p
                role="status"
                className="mt-1 text-caption text-status-warn-text"
                data-testid="nfe-aviso-quantidade"
              >
                {avisoQuantidadeAcima(formatNumeroPtBr(quantidade), formatNumeroPtBr(pedido.faltaT))}
              </p>
            )}
          </Field>

          <Field
            label="Valor unitário (R$/t)"
            error={fieldError("valor_unitario")}
            htmlFor="valor_unitario"
          >
            <input
              id="valor_unitario"
              type="number"
              step="0.01"
              min="0"
              data-testid="nfe-valor_unitario"
              {...register("valor_unitario", {
                setValueAs: (v) =>
                  v === "" || v === null || v === undefined
                    ? undefined
                    : Number(v),
              })}
              placeholder="Opcional"
              className={inputCls(!!fieldError("valor_unitario"))}
            />
          </Field>

          <Field
            label="Local de entrega"
            error={fieldError("local_entrega_id")}
            htmlFor="local_entrega_id"
          >
            <select
              id="local_entrega_id"
              data-testid="nfe-local_entrega_id"
              defaultValue=""
              {...register("local_entrega_id")}
              className={inputCls(!!fieldError("local_entrega_id"))}
            >
              <option value="">— Selecionar —</option>
              {locais.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.nome}
                </option>
              ))}
            </select>
          </Field>

          {tanquesDisponiveis.length > 0 && (
            <Field
              label={
                <span className="inline-flex items-center gap-1">
                  <TipBasic
                    label="Tanque de destino"
                    text="Tanque físico onde este ligante entrou — alimenta o saldo/nível por tanque. Opcional: sem ele, a entrada conta só no saldo geral da usina."
                  />
                </span>
              }
              error={fieldError("tanque_id")}
              htmlFor="tanque_id"
            >
              <select
                id="tanque_id"
                data-testid="nfe-tanque_id"
                defaultValue=""
                {...register("tanque_id")}
                className={inputCls(!!fieldError("tanque_id"))}
              >
                <option value="">— Selecionar —</option>
                {tanquesDisponiveis.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.codigo}
                  </option>
                ))}
              </select>
            </Field>
          )}

          <Field
            label="Data de chegada"
            error={fieldError("data_chegada")}
            htmlFor="data_chegada"
          >
            <input
              id="data_chegada"
              type="date"
              data-testid="nfe-data_chegada"
              {...register("data_chegada")}
              className={inputCls(!!fieldError("data_chegada"))}
            />
          </Field>

          <Field
            label={
              <span className="inline-flex items-center gap-1">
                <TipBasic
                  label="Ensaios anexos"
                  text="Liste os ensaios que acompanham esta NF-e (ex.: laudo técnico, certificado de qualidade). Estes serão vinculados como referência aos lotes futuros que consumirem esta NF-e."
                />
              </span>
            }
            error={fieldError("ensaios")}
            htmlFor="ensaios"
          >
            <input
              id="ensaios"
              data-testid="nfe-ensaios"
              {...register("ensaios")}
              placeholder="Ex.: Laudo cap, Penetração, Ductilidade"
              className={inputCls(!!fieldError("ensaios"))}
            />
          </Field>

          <div className="md:col-span-3">
            <Field
              label="Observação"
              error={fieldError("observacao")}
              htmlFor="observacao"
            >
              <textarea
                id="observacao"
                rows={2}
                data-testid="nfe-observacao"
                {...register("observacao")}
                placeholder="Notas adicionais (opcional)"
                className={inputCls(!!fieldError("observacao"))}
              />
            </Field>
          </div>

          <div className="md:col-span-3">
            <label className="block text-label-sm font-semibold text-lichen mb-1.5">
              Anexo PDF
            </label>
            <Dropzone
              accept="application/pdf"
              label="Arraste a NF-e em PDF aqui ou clique para selecionar"
              hint="Aceita: application/pdf · 1 arquivo por NF"
              onFiles={(files) => setFile(files[0] ?? null)}
            />
            {file && (
              <p className="mt-1.5 text-caption text-lichen" data-testid="nfe-file-selected">
                Selecionado: {file.name} ({(file.size / 1024).toFixed(0)} KB)
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-subtle">
          <button
            type="button"
            onClick={() => {
              reset();
              setFile(null);
              setState(null);
            }}
            disabled={pending}
            className="px-3 py-1.5 rounded-md text-body-sm font-semibold text-lichen hover:text-forest-ink disabled:opacity-50"
            data-testid="nfe-reset"
          >
            Limpar
          </button>
          <button
            type="submit"
            disabled={pending}
            className={clsx(
              "px-4 py-1.5 rounded-md text-body-sm font-semibold",
              "bg-accent-700 hover:bg-accent-900 text-paper",
              "transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
              "inline-flex items-center gap-2 whitespace-nowrap"
            )}
            data-testid="nfe-submit"
          >
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar rascunho"}
          </button>
        </div>
      </form>
    </FormPanel>
  );
}

// ---- helpers locais ----

function inputCls(hasError: boolean): string {
  return clsx(
    "block w-full",
    "bg-paper border rounded-md",
    "px-3 py-2 text-body-sm text-forest-ink",
    "placeholder:text-lichen",
    "focus:outline-hidden focus:ring-1 focus:ring-accent-500 focus:border-accent-500",
    "disabled:opacity-60",
    hasError ? "border-status-block-dot" : "border-input"
  );
}

function Field({
  label,
  error,
  htmlFor,
  children,
}: {
  label: ReactNode;
  error?: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={htmlFor}
        className="block text-label-sm font-semibold text-lichen mb-1.5"
      >
        {label}
      </label>
      {children}
      {error && (
        <p
          role="alert"
          className="mt-1 text-caption text-status-block-dot"
          data-error-for={htmlFor}
        >
          {error}
        </p>
      )}
    </div>
  );
}
