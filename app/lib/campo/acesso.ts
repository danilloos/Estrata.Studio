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

const FichasPorCodigo = z.record(z.string(), z.record(z.string(), z.number()));

/** Obra em que a pessoa preenche ficha de ensaio, com tudo o que o cálculo no aparelho usa. */
const ObraPacote = z.object({
  id: z.string().guid(),
  nome: z.string(),
  /** Nulo para quem é só laboratório: a visão dele não traz a concessão. */
  concessaoId: z.string().guid().nullable(),
  /** Fichas de `FICHAS_CAMPO` ligadas nesta obra. */
  ensaios: z.array(z.string()),
  /** Limites da obra por ficha (`lim_*`). */
  limites: FichasPorCodigo,
  /** Misturas em uso; `gmm` só com ensaio Rice validado da mistura. */
  tracos: z.array(z.object({ id: z.string().guid(), rotulo: z.string(), temperaturaAlvo: z.number().nullable(), gmm: z.number().nullable() })),
  /** Ensaios de compactação validados, para a referência do frasco de areia. */
  fe02: z.array(z.object({ id: z.string().guid(), codigo: z.string(), densSecaMax: z.number().nullable(), umidadeOtima: z.number().nullable() })),
});
export type ObraPacote = z.infer<typeof ObraPacote>;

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
  /** Fichas de ensaio (aplicativo 0.9.0). O padrão aceita o pacote que uma versão anterior deixou guardado. */
  obras: z.array(ObraPacote).default([]),
  equipamentos: z.array(z.object({ id: z.string().guid(), codigo: z.string(), descricao: z.string(), validade: z.string().nullable() })).default([]),
});
export type Pacote = z.infer<typeof PacoteSchema>;
