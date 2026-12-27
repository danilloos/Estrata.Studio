"use client";

import * as RadixDialog from "@radix-ui/react-dialog";
import { FecharIcon } from "@/components/icons/acao";

/**
 * Modal — janela flutuante genérica (rework de Tarefas 0043).
 *
 * ConfirmDialog (irmão) é deliberadamente específico p/ ação irreversível;
 * este é o genérico composável: children + título + largura + scroll
 * interno. Radix dá focus-trap/Escape/aria-modal de graça (mesma base do
 * CommandPalette). DS Studio: overlay forest-ink/40, papel elevado com
 * elev-lattice (D25), tipografia display no título (D24).
 */

export interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  titulo: string;
  descricao?: string;
  /** Largura máxima. Default "2xl" (672px). */
  maxW?: "lg" | "xl" | "2xl" | "3xl" | "4xl";
  children: React.ReactNode;
}

const MAXW_CLS: Record<NonNullable<ModalProps["maxW"]>, string> = {
  lg: "max-w-lg",
  xl: "max-w-xl",
  "2xl": "max-w-2xl",
  "3xl": "max-w-3xl",
  "4xl": "max-w-4xl",
};

export function Modal({
  open,
  onOpenChange,
  titulo,
  descricao,
  maxW = "2xl",
  children,
}: ModalProps) {
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        {/* T-159 fatia 2: entrada lattice (globals.css) — overlay fade,
            painel assenta. Mesmo padrão de ConfirmDialog/FormPanel. */}
        <RadixDialog.Overlay
          className="fixed inset-0 z-90 bg-forest-ink/40 backdrop-blur-[1px] animate-overlay-enter"
          data-testid="modal-overlay"
        />
        <RadixDialog.Content
          className={`fixed left-1/2 top-1/2 z-95 w-[calc(100vw-2rem)] ${MAXW_CLS[maxW]} -translate-x-1/2 -translate-y-1/2 rounded-card bg-paper elev-lattice flex max-h-[88vh] flex-col focus:outline-hidden animate-panel-enter`}
          data-testid="modal-content"
        >
          <header className="flex items-start justify-between gap-3 border-b border-data px-5 py-4">
            <div className="min-w-0">
              <RadixDialog.Title className="font-display text-app-card text-forest-ink truncate">
                {titulo}
              </RadixDialog.Title>
              {descricao && (
                <RadixDialog.Description className="mt-0.5 text-app-label text-lichen">
                  {descricao}
                </RadixDialog.Description>
              )}
            </div>
            <RadixDialog.Close
              className="-mr-2 -mt-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full text-lichen hover:bg-parchment hover:text-forest-ink"
              aria-label="Fechar"
              data-testid="modal-close"
            >
              <FecharIcon width={20} height={20} />
            </RadixDialog.Close>
          </header>
          <div className="overflow-y-auto overscroll-contain px-5 py-4" data-testid="modal-body">
            {children}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
