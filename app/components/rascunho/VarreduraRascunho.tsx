"use client";

import { useEffect } from "react";
import { varrerRascunhosVencidos } from "@/lib/rascunho/armazenamento";

/**
 * Apaga os rascunhos vencidos do aparelho (de qualquer usuário) quando o app abre. Montado no layout raiz:
 * roda em toda página, inclusive no login e em `/obras`, sem precisar de sessão. Sem estado e sem render.
 * O layout raiz não remonta nas navegações do app, então roda uma vez por carga da página.
 * `varrerRascunhosVencidos` nunca lança.
 */
export function VarreduraRascunho() {
  useEffect(() => {
    varrerRascunhosVencidos();
  }, []);
  return null;
}
