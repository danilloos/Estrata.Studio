"use client";

import { InlineMath } from "react-katex";
import "katex/dist/katex.min.css";

/**
 * Fórmula em KaTeX com o CSS dele. Só `FormulaTex` importa este arquivo, e só sob demanda (`next/dynamic`): assim
 * o KaTeX (JS e CSS) não entra no carregamento inicial das telas que mostram fórmula.
 */
export default function FormulaTexCarregada({ tex }: { readonly tex: string }) {
  return <InlineMath math={tex} />;
}
