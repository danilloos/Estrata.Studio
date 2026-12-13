import { z } from "@/lib/zod";
import { CAMPOS_RECONHECIDOS } from "@/lib/domain/malha/campos";

/**
 * Contrato da importação de malha (T-169 f3).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §8. O navegador lê o KMZ e
 * manda as linhas normalizadas (`MarcoNormalizado`, lib/domain/malha/marcos.ts),
 * mas o servidor NÃO confia nisso: revalida tudo aqui. O cliente envia em
 * lotes de até 1000 marcos (`MAX_MARCOS_POR_LOTE`) — cada POST é pequeno e o
 * upsert pela chave natural é idempotente, então reenviar um lote é seguro.
 */

export const MAX_MARCOS_POR_LOTE = 1000;

const RODOVIA = /^[^/]{1,40}\/[A-Z]{2}$/;
const CHAVES_RECONHECIDAS = new Set(CAMPOS_RECONHECIDOS.map((c) => c.chave));

const km = z.number().finite().min(0).max(99_999.999);

const marcoSchema = z
  .object({
    linha: z.number().int().positive(),
    rodovia: z.string().regex(RODOVIA),
    uf: z.string().regex(/^[A-Z]{2}$/),
    km,
    rodovia_coincidente: z.string().regex(RODOVIA).nullable(),
    km_coincidente: km.nullable(),
    lon: z.number().finite().min(-180).max(180),
    lat: z.number().finite().min(-90).max(90),
    atributos: z
      .record(z.string(), z.union([z.string().max(500), z.number().finite(), z.boolean()]))
      .refine((a) => Object.keys(a).every((k) => CHAVES_RECONHECIDAS.has(k)), {
        message: "atributo fora do padrão de campos",
      }),
    extras: z
      .record(z.string().min(1).max(120), z.string().max(1000))
      .refine((e) => Object.keys(e).length <= 60, { message: "extras demais" }),
  })
  .refine((m) => m.rodovia.endsWith(`/${m.uf}`), { message: "UF diferente da rodovia" })
  .refine((m) => (m.rodovia_coincidente === null) === (m.km_coincidente === null), {
    message: "leito coincidente exige rodovia e km coincidentes juntos",
  });

export const importarMalhaSchema = z.object({
  marcos: z
    .array(marcoSchema)
    .min(1)
    .max(MAX_MARCOS_POR_LOTE)
    // Endereço repetido no mesmo lote faria o upsert falhar no banco
    // ("ON CONFLICT DO UPDATE command cannot affect row a second time").
    .refine((ms) => new Set(ms.map((m) => `${m.rodovia}|${m.km}`)).size === ms.length, {
      message: "rodovia+km repetido no lote",
    }),
  /** T-208: só o último lote da importação renomeia as obras automáticas. */
  final: z.boolean().default(false),
});

export type MarcoImportado = z.infer<typeof marcoSchema>;
export type ImportarMalhaInput = z.infer<typeof importarMalhaSchema>;
