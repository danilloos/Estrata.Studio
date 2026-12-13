"use client";

import { useEffect, type RefObject } from "react";

/**
 * Teclado dos menus da barra superior (T-282; 2ª ocorrência, junto de `ClienteSwitcher`).
 * - Ao abrir, o foco vai para o primeiro item (`[role=menuitem]` habilitado dentro de `menuRef`).
 * - Esc fecha e devolve o foco ao botão.
 * - Seta para baixo/cima (com volta), Home e End movem entre os itens. Tab segue o fluxo normal.
 */
export interface UseMenuTecladoOpcoes {
  aberto: boolean;
  fechar: () => void;
  menuRef: RefObject<HTMLElement | null>;
  botaoRef: RefObject<HTMLElement | null>;
}

const ITENS = '[role="menuitem"]:not(:disabled):not([aria-disabled="true"])';

function itensDo(menu: HTMLElement | null): HTMLElement[] {
  return menu ? Array.from(menu.querySelectorAll<HTMLElement>(ITENS)) : [];
}

export function useMenuTeclado({ aberto, fechar, menuRef, botaoRef }: UseMenuTecladoOpcoes): void {
  // Foco no primeiro item quando o menu abre.
  useEffect(() => {
    if (!aberto) return;
    itensDo(menuRef.current)[0]?.focus();
  }, [aberto, menuRef]);

  useEffect(() => {
    if (!aberto) return;
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === "Escape") {
        fechar();
        botaoRef.current?.focus();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
      const alvo = e.target as Node | null;
      const noMenu = !!alvo && !!menuRef.current?.contains(alvo);
      const noBotao = !!alvo && !!botaoRef.current?.contains(alvo);
      if (!noMenu && !noBotao) return;
      const itens = itensDo(menuRef.current);
      if (itens.length === 0) return;
      e.preventDefault();
      const atual = itens.indexOf(document.activeElement as HTMLElement);
      let proximo: number;
      if (e.key === "Home") proximo = 0;
      else if (e.key === "End") proximo = itens.length - 1;
      else if (atual < 0) proximo = e.key === "ArrowDown" ? 0 : itens.length - 1;
      else proximo = (atual + (e.key === "ArrowDown" ? 1 : -1) + itens.length) % itens.length;
      itens[proximo].focus();
    }
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [aberto, fechar, menuRef, botaoRef]);
}
