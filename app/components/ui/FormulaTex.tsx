"use client";

import { createContext, useContext } from "react";
import dynamic from "next/dynamic";

/** O texto da fórmula chega ao aviso de "carregando" por contexto: o `loading` do `next/dynamic` não recebe props. */
const TexEmEspera = createContext("");

function TextoEmEspera() {
  return <code className="font-mono">{useContext(TexEmEspera)}</code>;
}

/** KaTeX (JS e CSS) só no cliente e só quando uma fórmula aparece: fora do carregamento inicial da página. */
const FormulaTexCarregada = dynamic(() => import("./FormulaTexCarregada"), { ssr: false, loading: TextoEmEspera });

/**
 * Fórmula LaTeX da célula ou da memória de cálculo. Enquanto o KaTeX carrega (e no HTML do servidor) mostra o
 * próprio texto da fórmula, para não deixar o lugar vazio.
 */
export function FormulaTex({ tex }: { readonly tex: string }) {
  return (
    <TexEmEspera.Provider value={tex}>
      <FormulaTexCarregada tex={tex} />
    </TexEmEspera.Provider>
  );
}
