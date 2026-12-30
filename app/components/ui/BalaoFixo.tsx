"use client";

import { useEffect, useRef, type ReactNode } from "react";
import clsx from "clsx";

/**
 * Casca do balão fixo sobre um mapa (T-281, DECISÃO-127). Genérica: não conhece
 * o assunto. O pai precisa ser `relative` e do tamanho do mapa.
 *
 * Desktop: canto superior esquerdo, 288 px. Celular: largura toda, embaixo, acima dos controles
 * do mapa (z-30) e com no máximo 60 % da altura do mapa (rola por dentro).
 * Escape fecha e devolve o foco ao elemento que o tinha ao abrir.
 */
export interface BalaoFixoProps {
  /** `aria-label` da região. */
  rotulo: string;
  onFechar: () => void;
  children: ReactNode;
  className?: string;
}

const CASCA =
  "absolute z-30 inset-x-2 bottom-2 sm:inset-x-auto sm:bottom-auto sm:top-3 sm:left-3 sm:w-72 max-h-[60%] sm:max-h-[calc(100%-1rem)] overflow-y-auto rounded-card border border-data bg-paper/95 p-3 shadow-xs animate-page-enter motion-reduce:animate-none";

export function BalaoFixo({ rotulo, onFechar, children, className }: BalaoFixoProps) {
  const origemRef = useRef<Element | null>(null);
  const onFecharRef = useRef(onFechar);
  useEffect(() => {
    onFecharRef.current = onFechar;
  });

  useEffect(() => {
    origemRef.current = document.activeElement;
    function aoTeclar(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      onFecharRef.current();
      const origem = origemRef.current;
      if (origem instanceof HTMLElement && origem !== document.body && origem.isConnected) origem.focus();
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, []);

  return (
    <div role="region" aria-label={rotulo} className={clsx(CASCA, className)}>
      {children}
    </div>
  );
}
