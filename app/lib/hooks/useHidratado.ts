"use client";

import { useEffect, useState } from "react";

/**
 * `false` no HTML do servidor e até o React assumir a página; `true` depois. Botão que só existe no cliente
 * (abrir painel, câmera, passo do assistente) usa isto para dizer que ainda não está pronto, em vez de engolir o toque.
 * Controle que grava prefere formulário nativo com ação no servidor (ver `lib/obra/entrar_form.ts`).
 */
export function useHidratado(): boolean {
  const [pronto, setPronto] = useState(false);
  useEffect(() => setPronto(true), []);
  return pronto;
}

/** Atributos do botão enquanto a página não está interativa (a aparência vem de `CLASSE_ESPERA`). */
export function esperaProps(pronto: boolean): { "data-pronto": "true" | "false"; "aria-disabled"?: true } {
  return pronto ? { "data-pronto": "true" } : { "data-pronto": "false", "aria-disabled": true };
}

/** Cursor de espera e aparência mais fraca enquanto `data-pronto="false"`. */
export const CLASSE_ESPERA = "data-[pronto=false]:cursor-progress data-[pronto=false]:opacity-60";
