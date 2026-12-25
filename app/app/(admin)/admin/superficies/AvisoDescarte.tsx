"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

/**
 * Aviso curto "Arquivo descartado" da tela `/admin/superficies`.
 * Mora acima da lista (e não dentro do botão) porque, depois do descarte, a linha do arquivo sai da tela
 * e leva o botão junto: um aviso dentro dele sumiria no mesmo instante. Some sozinho; `role="status"` avisa o leitor de tela.
 */
const AvisoCtx = createContext<(() => void) | null>(null);

/** Devolve a função que mostra o aviso; fora do provedor não faz nada. */
export function useAvisoDescarte(): () => void {
  return useContext(AvisoCtx) ?? (() => {});
}

export function AvisoDescarteProvider({ children, duracaoMs = 4000 }: { children: React.ReactNode; duracaoMs?: number }) {
  const [visivel, setVisivel] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const avisar = useCallback(() => {
    setVisivel(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setVisivel(false), duracaoMs);
  }, [duracaoMs]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <AvisoCtx.Provider value={avisar}>
      {children}
      <div role="status" className="px-4 pb-3 text-app-label text-status-ok-text empty:hidden">
        {visivel ? "Arquivo descartado" : null}
      </div>
    </AvisoCtx.Provider>
  );
}
