"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

/**
 * Aviso curto "Arquivo descartado" da tela `/admin/superficies`.
 * Não mora dentro do botão porque, depois do descarte, a linha do arquivo sai da tela e leva o botão junto:
 * um aviso dentro dele sumiria no mesmo instante. Some sozinho; `role="status"` avisa o leitor de tela.
 *
 * Dois usos: sem `local`, o provedor desenha o aviso acima dos filhos (uso simples). Com `local`, quem desenha o aviso é
 * `AvisoDescarteLocal`, dentro da lista de arquivos da superfície onde o descarte aconteceu (a lista abre sob a linha da superfície).
 */
type Avisar = (onde: string | null) => void;
const AvisoCtx = createContext<Avisar | null>(null);
/** Qual superfície a lista em volta representa; `null` fora de uma lista. */
const EscopoCtx = createContext<string | null>(null);
/** Estado do aviso: visível ou não, e em qual lista (`null` = aviso do provedor). */
const EstadoCtx = createContext<{ visivel: boolean; onde: string | null }>({ visivel: false, onde: null });

/** Devolve a função que mostra o aviso; fora do provedor não faz nada. */
export function useAvisoDescarte(): () => void {
  const avisar = useContext(AvisoCtx);
  const escopo = useContext(EscopoCtx);
  return useCallback(() => avisar?.(escopo), [avisar, escopo]);
}

export function AvisoDescarteProvider({
  children,
  duracaoMs = 4000,
  local = false,
}: {
  children: React.ReactNode;
  duracaoMs?: number;
  local?: boolean;
}) {
  const [estado, setEstado] = useState<{ visivel: boolean; onde: string | null }>({ visivel: false, onde: null });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const avisar = useCallback<Avisar>(
    (onde) => {
      setEstado({ visivel: true, onde });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setEstado((e) => ({ ...e, visivel: false })), duracaoMs);
    },
    [duracaoMs],
  );

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  return (
    <AvisoCtx.Provider value={avisar}>
      <EstadoCtx.Provider value={estado}>
        {!local && (
          <div role="status" className="px-4 pb-3 text-app-label text-status-ok-text empty:hidden">
            {estado.visivel ? "Arquivo descartado" : null}
          </div>
        )}
        {children}
      </EstadoCtx.Provider>
    </AvisoCtx.Provider>
  );
}

/** Aviso e escopo de uma lista de arquivos: o descarte feito dentro dela mostra "Arquivo descartado" aqui, junto da lista. */
export function AvisoDescarteLocal({ superficieId, children }: { superficieId: string; children: React.ReactNode }) {
  const { visivel, onde } = useContext(EstadoCtx);
  return (
    <EscopoCtx.Provider value={superficieId}>
      <div role="status" className="pb-2 text-app-label text-status-ok-text empty:hidden">
        {visivel && onde === superficieId ? "Arquivo descartado" : null}
      </div>
      {children}
    </EscopoCtx.Provider>
  );
}
