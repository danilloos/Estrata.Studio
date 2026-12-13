import { z } from "@/lib/zod";

/**
 * String opcional com limite. String vazia (ou só espaços) → `undefined`,
 * que a camada de query converte em `null` via `?? null`.
 *
 * Substitui o padrão `.optional().or(z.literal("").transform(() => null))`,
 * que NÃO dispara quando o schema-base já aceita "" (`z.string().max(N)` sem
 * `.min(1)`): o "" passava intacto e ia pro banco como "" em vez de null.
 * Mesma armadilha corrigida no lote em 2026-09-22 (`861dbf9`); extraído de
 * 2 cópias idênticas (`lib/pilha/schema.ts`, `lib/jazida/schema.ts`).
 */
export const optionalString = (max: number, msg?: string) =>
  z
    .string()
    .trim()
    .max(max, msg)
    .transform((v) => (v === "" ? undefined : v))
    .optional();
