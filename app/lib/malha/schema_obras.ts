import { z } from "@/lib/zod";

/**
 * Contrato da importação de obras do KMZ PER (T-169 f6).
 *
 * Spec — SPECS-Pavicycle.studio.md §T-169-Malha §6.2 e §8. O navegador lê o
 * KMZ e agrupa as candidatas ("juntar"), mas o servidor NÃO confia: revalida
 * tudo aqui. `tipo` chega como chave do catálogo fixo OU id de
 * `tipo_obra_cliente` — quem decide o que é o quê é `importar_obras.ts` (zod
 * não consulta banco).
 *
 * Diferente da malha (§8), a gravação NÃO é idempotente: obra não tem chave
 * natural (o nome do placemark é texto livre), então reimportar o mesmo KMZ
 * duplica. A UI avisa; o servidor não tenta deduzir.
 */

const RODOVIA = /^[^/]{1,40}\/[A-Z]{2}$/;
const km = z.number().finite().min(0).max(99_999.999);
const CHAVE_TIPO = /^[a-z0-9_]{2,40}$/; // mesmo CHECK de tipo_obra_cliente.codigo

export const candidataObraSchema = z.object({
  /** Posição no arquivo (1-based) — só identifica a linha em mensagens. */
  linha: z.number().int().positive(),
  nome: z.string().min(1).max(200),
  /** Chave do catálogo fixo (`TIPOS_OBRA`) OU uuid de `tipo_obra_cliente`. */
  tipo: z
    .string()
    .refine((t) => CHAVE_TIPO.test(t) || z.string().guid().safeParse(t).success, {
      message: "tipo fora do padrão",
    }),
  rodovia: z.string().regex(RODOVIA),
  km_inicial: km,
  km_final: km,
  sentido: z.string().max(120).nullable(),
  ano_concessao: z.number().int().min(1).max(50).nullable(),
  origem_per: z
    .record(z.string().min(1).max(120), z.string().max(1000))
    .refine((o) => Object.keys(o).length <= 60, { message: "origem_per demais" }),
  /** Candidatas com o mesmo `grupo` viram UMA obra (§6.2 "juntar candidatas"). */
  grupo: z.number().int().min(0),
  lote_id: z.string().guid().nullable(),
});

export const importarObrasSchema = z
  .object({
    obras: z.array(candidataObraSchema).min(1).max(500),
  })
  // km_final >= km_inicial já é CHECK no banco; barrar aqui dá mensagem melhor.
  .refine(
    ({ obras }) => obras.every((o) => o.km_final >= o.km_inicial),
    { message: "km final antes do km inicial em alguma faixa." }
  );

export type CandidataImportada = z.infer<typeof candidataObraSchema>;
export type ImportarObrasInput = z.infer<typeof importarObrasSchema>;
