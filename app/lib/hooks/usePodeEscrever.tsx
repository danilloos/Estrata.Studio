"use client";

import { createContext, useContext, type ReactNode } from "react";

/**
 * T-214 D2: o layout `(operacao)` calcula `podeEscrever(obra)` (lib/auth.ts)
 * uma vez e entrega aos componentes de cliente por contexto, para nao passar
 * o boolean por dezenas de props. Padrao `true`: fora do provider (admin,
 * testes) nada some; o banco continua sendo a trava real (migration 0112).
 */
const PodeEscreverContext = createContext<boolean>(true);

export function PodeEscreverProvider({
  podeEscrever,
  children,
}: {
  podeEscrever: boolean;
  children: ReactNode;
}) {
  return <PodeEscreverContext.Provider value={podeEscrever}>{children}</PodeEscreverContext.Provider>;
}

export function usePodeEscrever(): boolean {
  return useContext(PodeEscreverContext);
}

/** Renderiza os filhos so quando o usuario pode escrever. */
export function SoEscrita({ children }: { children: ReactNode }) {
  return usePodeEscrever() ? <>{children}</> : null;
}
