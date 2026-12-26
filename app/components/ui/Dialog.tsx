"use client";

import { AlertaIcon } from "@/components/icons/sinais";
import { useState } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import clsx from "clsx";

/**
 * Dialog · ação irreversível (T-87a) — DS §10.3.
 *
 * Radix (`react-dialog`) porque focus-trap, Escape, `aria-modal` e devolução
 * de foco ao trigger são exatamente o tipo de detalhe que vale não
 * reimplementar — o projeto já usa Radix para Tabs (FE02) com o mesmo
 * raciocínio.
 *
 * A DS exige confirmação com JUSTIFICATIVA registrada em qualquer ação
 * destrutiva (bloquear lote etc.) — por isso `ConfirmDialog` sempre tem um
 * campo de texto, nunca é um simples Ok/Cancelar. O botão de confirmar é
 * vermelho (`--status-block-*`), nunca Forest Ink — é a única exceção à
 * regra "CTA é sempre Forest Ink", porque aqui o CTA é destrutivo por
 * definição.
 */
export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  titulo: string;
  descricao: string;
  /** Rótulo do campo de justificativa. */
  justificativaLabel?: string;
  confirmarLabel?: string;
  cancelarLabel?: string;
  /**
   * Devolver uma frase (texto) mantém o diálogo aberto, com o texto digitado e
   * a frase junto do campo (recusa do servidor). Qualquer outro retorno fecha.
   */
  onConfirmar: (justificativa: string) => void | string | null | Promise<void | string | null>;
  /** Mínimo de caracteres da justificativa (sem espaços nas pontas): mostra a dica e valida antes de enviar. */
  justificativaMin?: number;
  /** `data-testid` da dica do mínimo e da frase de erro (só aparecem com `justificativaMin` / recusa). */
  testIdDica?: string;
  testIdErro?: string;
  /** Limite de caracteres do campo; com ele a tela mostra o contador "n/max". */
  justificativaMax?: number;
  /** Motivo opcional: confirmar vale com o campo vazio (entrega texto vazio). Padrão: obrigatório. */
  justificativaOpcional?: boolean;
  /** Campos extras (ex.: select de parecer técnico) entre a descrição e a justificativa. */
  extraFields?: React.ReactNode;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  titulo,
  descricao,
  justificativaLabel = "Justificativa",
  confirmarLabel = "Confirmar",
  cancelarLabel = "Cancelar",
  onConfirmar,
  extraFields,
  justificativaMin,
  testIdDica,
  testIdErro,
  justificativaMax,
  justificativaOpcional = false,
}: ConfirmDialogProps) {
  const [justificativa, setJustificativa] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const podeConfirmar = (justificativaOpcional || justificativa.trim().length > 0) && !pending;

  function handleConfirmar() {
    if (!podeConfirmar) return;
    const texto = justificativa.trim();
    if (justificativaMin !== undefined && texto.length < justificativaMin) {
      setErro(`A justificativa precisa de pelo menos ${justificativaMin} caracteres.`);
      return;
    }
    setErro(null);
    setPending(true);
    void (async () => {
      try {
        const recusa = await onConfirmar(texto);
        if (typeof recusa === "string" && recusa) {
          setErro(recusa);
          return;
        }
        setJustificativa("");
        onOpenChange(false);
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <RadixDialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setJustificativa("");
          setErro(null);
        }
        onOpenChange(next);
      }}
    >
      <RadixDialog.Portal>
        {/* T-159 fatia 1: as classes antigas `animate-in fade-in` eram do
            tailwindcss-animate, plugin que nunca foi instalado — no-op
            silencioso desde a criação. Entrada agora em CSS puro (globals
            @keyframes), curva lattice: overlay fade 150ms, painel assenta
            220ms (propriedade `scale` compõe com os translate de centro). */}
        <RadixDialog.Overlay className="fixed inset-0 bg-forest-ink/40 z-90 animate-overlay-enter" />
        <RadixDialog.Content
          className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-91 w-[420px] max-w-[92vw] rounded-card bg-paper p-6 elev-lattice animate-panel-enter"
          data-confirm-dialog
        >
          <div className="flex items-start gap-2.5 mb-2">
            <AlertaIcon className="mt-0.5 flex-none text-status-block-text" />
            <RadixDialog.Title className="font-display text-app-card text-forest-ink">
              {titulo}
            </RadixDialog.Title>
          </div>
          <RadixDialog.Description className="text-app-body text-lichen mb-4">
            {descricao}
          </RadixDialog.Description>

          {extraFields && <div className="mb-4">{extraFields}</div>}

          <label className="block mb-5">
            <span className="text-app-label font-medium text-lichen">
              {justificativaLabel}
            </span>
            <textarea
              value={justificativa}
              onChange={(e) => {
                setJustificativa(e.target.value);
                setErro(null);
              }}
              rows={3}
              maxLength={justificativaMax}
              aria-invalid={erro ? true : undefined}
              className="mt-1.5 w-full px-3 py-2 rounded-input border border-data text-app-body resize-none"
              data-confirm-dialog-justificativa
            />
            {justificativaMin !== undefined && (
              <span className="block mt-1 text-app-label text-lichen" data-testid={testIdDica}>
                Obrigatória, com mínimo de {justificativaMin} caracteres.
              </span>
            )}
            {justificativaMax !== undefined && (
              <span className="block mt-1 text-app-label text-lichen text-right">
                {justificativa.length}/{justificativaMax}
              </span>
            )}
            {erro && (
              <span role="alert" className="block mt-1 text-app-label text-status-block-text" data-testid={testIdErro}>
                {erro}
              </span>
            )}
          </label>

          <div className="flex items-center justify-end gap-2.5">
            <RadixDialog.Close asChild>
              <button type="button" className="btn btn-outline btn-sm">
                {cancelarLabel}
              </button>
            </RadixDialog.Close>
            <button
              type="button"
              onClick={handleConfirmar}
              disabled={!podeConfirmar}
              data-confirm-dialog-confirmar
              className={clsx(
                "btn btn-sm",
                "bg-status-block-text text-parchment hover:bg-status-block-text/90",
                !podeConfirmar && "opacity-50 cursor-not-allowed"
              )}
            >
              {pending ? "Aplicando…" : confirmarLabel}
            </button>
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
