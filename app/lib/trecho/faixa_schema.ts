import { z } from "@/lib/zod";
import { TRECHO_FAIXAS, normalizarFaixa } from "./status";

/** Converte o código antigo (`faixa_a/b/c`) no novo na entrada; o resto segue como veio. */
export const faixaNormalizada = (v: string): string => String(normalizarFaixa(v));

/**
 * Faixa de rolamento de uma saída ou descarga: aceita o código antigo (fila offline, página em cache),
 * entrega o código novo e recusa o que não é da lista. Mesma lista do banco.
 */
export const faixaDaLista = (mensagem: string) =>
  z
    .string({ error: mensagem })
    .transform(faixaNormalizada)
    .pipe(z.enum(TRECHO_FAIXAS as [string, ...string[]], { error: mensagem }));
