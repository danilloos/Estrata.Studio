/**
 * Contrato de acesso do aplicativo de campo (`movel/`): entrar, pacote do turno e erros.
 *
 * Módulo PURO (sem I/O, sem `server-only`, sem `next/*`): o servidor monta e o aplicativo confere a mesma forma. A guarda
 * `lib/campo/__tests__/pureza_movel.test.ts` vigia os imports.
 */

import { z } from "@/lib/zod";
import type { SyncErrorCode } from "@/lib/offline/envelope";

/** `aceite`: falta aceitar a política vigente do cliente, o que se faz no site. */
export type CodigoErroMovel = SyncErrorCode | "aceite";

const agora = { serverNow: z.string().datetime() };

export const ErroMovelSchema = z.object({
  ok: z.literal(false),
  code: z.string(),
  error: z.string(),
  /** Segundos até a próxima tentativa de senha valer. */
  esperaS: z.number().optional(),
});
export type ErroMovel = { ok: false; code: CodigoErroMovel; error: string; esperaS?: number };

export const EntrarSchema = z.object({ ok: z.literal(true), token: z.string().min(1), ...agora });

export const PacoteSchema = z.object({
  ok: z.literal(true),
  ...agora,
  usuario: z.object({ id: z.string().guid(), nome: z.string() }),
  cliente: z.object({ nome: z.string(), logoUrl: z.string().nullable() }),
  concessoes: z.array(
    z.object({
      id: z.string().guid(),
      nome: z.string(),
      codigo: z.string().nullable(),
      logoUrl: z.string().nullable(),
      rodovias: z.array(z.string()),
      podeGravar: z.boolean(),
    }),
  ),
});
export type Pacote = z.infer<typeof PacoteSchema>;
