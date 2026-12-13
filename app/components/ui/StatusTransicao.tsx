"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/ui/Dialog";
import {
  enqueueOfflineOp,
  isNetworkError,
  isOffline,
} from "@/lib/offline/submit";
import type { OfflineOp } from "@/lib/offline/protocol";

/**
 * StatusTransicao (T-217 item 9) — um botão de transição de status.
 *
 * Substitui o par `FormTransicao`/`ConfirmTransicao` que existia copiado em
 * `DosagemStatusActions`, `FichaStatusActions`, `LoteStatusActions` e
 * `PeriodoStatusActions`. Sem justificativa: `<form>` com submit direto. Com
 * justificativa: botão abre o diálogo de confirmação (DS §6.3, o
 * `ConfirmDialog` compartilhado, que fica aberto com o texto quando a
 * justificativa é curta ou o servidor recusa). Nada aqui conhece o módulo —
 * cada caller passa ids, rótulo, classes e a Server Action.
 *
 * `operacaoOffline` (opcional): offline ou erro de rede enfileira a operação
 * (T-60, LWW) em vez de chamar `executar`.
 */
export type StatusTransicaoState =
  | { ok: true }
  | { ok: false; error?: string }
  | null;

export interface StatusTransicaoProps {
  target: string;
  label: string;
  /** Prefixo dos `data-testid` (`<prefixo>-form-<target>`, `-button-`, `-error-`, `-queued-`). */
  testPrefix: string;
  /** Campos hidden enviados com a ação (ex.: `{ loteId }`); `novoStatus` é acrescentado. */
  campos: Record<string, string>;
  exigeJustificativa: boolean;
  executar: (formData: FormData) => Promise<StatusTransicaoState>;
  operacaoOffline?: (justificativa: string) => OfflineOp;
  classeContainer: string;
  classeBotao: (pending: boolean) => string;
  /**
   * Atributos `data-*` do container. Quando informado, `data-exige-justificativa`
   * é acrescentado automaticamente.
   */
  dataAttrs?: Record<string, string>;
  justificativaLabel?: string;
  /**
   * Frase do diálogo. Padrão: aviso de ação irreversível. Quem sabe que a
   * transição se desfaz (ex.: reabrir) passa a frase verdadeira.
   */
  descricao?: string;
  /** Mínimo de caracteres (sem espaços nas pontas); valida no diálogo antes de enviar. */
  justificativaMin?: number;
  /** Campo extra no diálogo de confirmação (ex.: parecer técnico da ficha). */
  campoExtra?: {
    nome: string;
    render: (valor: string, setValor: (v: string) => void) => ReactNode;
  };
}

const SEM_CONEXAO = "Sem conexão e fila offline indisponível.";
const DESCRICAO_IRREVERSIVEL =
  "Ação registrada com justificativa técnica — não pode ser desfeita.";

export function StatusTransicao({
  target,
  label,
  testPrefix,
  campos,
  exigeJustificativa,
  executar,
  operacaoOffline,
  classeContainer,
  classeBotao,
  dataAttrs,
  justificativaLabel = "Justificativa técnica",
  descricao = DESCRICAO_IRREVERSIVEL,
  justificativaMin,
  campoExtra,
}: StatusTransicaoProps) {
  // T-61.2: pending manual — React 18 não sustenta isPending de
  // useTransition através de await (padrão NfeFormPanel).
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<StatusTransicaoState>(null);
  const [queuedOffline, setQueuedOffline] = useState(false);
  const [extra, setExtra] = useState("");

  const dataProps: Record<string, string> = dataAttrs
    ? {
        ...dataAttrs,
        "data-exige-justificativa": exigeJustificativa ? "true" : "false",
      }
    : {};

  /** Devolve a frase de erro a mostrar no diálogo, ou `null` quando ele pode fechar. */
  async function submeter(formData: FormData, justificativa: string): Promise<string | null> {
    setPending(true);
    try {
      const enfileirar = async (): Promise<boolean> =>
        operacaoOffline
          ? enqueueOfflineOp(operacaoOffline(justificativa))
          : false;
      if (operacaoOffline && isOffline()) {
        if (await enfileirar()) {
          setState(null);
          setQueuedOffline(true);
          return null;
        }
        setState({ ok: false, error: SEM_CONEXAO });
        return SEM_CONEXAO;
      }
      try {
        const resultado = await executar(formData);
        setState(resultado);
        setQueuedOffline(false);
        // Sucesso: a revalidação do Next refaz a página com novo status.
        return resultado !== null && !resultado.ok
          ? (resultado.error ?? "Não foi possível concluir a ação.")
          : null;
      } catch (err) {
        if (operacaoOffline && isNetworkError(err) && (await enfileirar())) {
          setState(null);
          setQueuedOffline(true);
          return null;
        }
        throw err;
      }
    } finally {
      setPending(false);
    }
  }

  function montarFormData(justificativa?: string): FormData {
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) fd.set(k, v);
    fd.set("novoStatus", target);
    if (justificativa !== undefined) {
      fd.set("justificativa", justificativa);
      if (campoExtra && extra) fd.set(campoExtra.nome, extra);
    }
    return fd;
  }

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    void submeter(formData, String(formData.get("justificativa") ?? ""));
  };

  const erro = state !== null && !state.ok ? state.error : undefined;

  const avisos = (
    <>
      {queuedOffline && (
        <p
          className="mt-2 text-app-label text-status-warn-text"
          role="status"
          data-testid={`${testPrefix}-queued-${target}`}
        >
          Alteração salva OFFLINE — será aplicada quando a conexão voltar
          (ver indicador no canto da tela).
        </p>
      )}
      {erro && !open && (
        <p
          className="mt-2 text-app-label text-status-block-text"
          role="alert"
          data-testid={`${testPrefix}-error-${target}`}
        >
          {erro}
        </p>
      )}
    </>
  );

  if (!exigeJustificativa) {
    return (
      <form
        onSubmit={onSubmit}
        className={classeContainer}
        data-testid={`${testPrefix}-form-${target}`}
        {...dataProps}
      >
        {Object.entries(campos).map(([nome, valor]) => (
          <input key={nome} type="hidden" name={nome} value={valor} />
        ))}
        <input type="hidden" name="novoStatus" value={target} />
        <button
          type="submit"
          disabled={pending}
          className={classeBotao(pending)}
          data-testid={`${testPrefix}-button-${target}`}
        >
          {pending ? "Salvando…" : label}
        </button>
        {avisos}
      </form>
    );
  }

  return (
    <div
      className={classeContainer}
      data-testid={`${testPrefix}-form-${target}`}
      {...dataProps}
    >
      <button
        type="button"
        disabled={pending}
        onClick={() => setOpen(true)}
        className={classeBotao(pending)}
        data-testid={`${testPrefix}-button-${target}`}
      >
        {pending ? "Salvando…" : label}
      </button>
      {avisos}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        titulo={`${label}?`}
        descricao={descricao}
        justificativaLabel={justificativaLabel}
        justificativaMin={justificativaMin}
        testIdDica={`${testPrefix}-dialog-dica-${target}`}
        testIdErro={`${testPrefix}-dialog-erro-${target}`}
        confirmarLabel={label}
        onConfirmar={(justificativa) =>
          submeter(montarFormData(justificativa), justificativa)
        }
        extraFields={campoExtra?.render(extra, setExtra)}
      />
    </div>
  );
}
