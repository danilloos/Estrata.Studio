/**
 * Schema Zod da Usina (T-BrasilAPI).
 *
 * Usina é obra-scoped (multi-tenant + obra_id). Diferente do fornecedor,
 * a usina tem latitude/longitude que podem ser alimentadas pelo lookup de
 * CEP da BrasilAPI.
 */

import { z, msgTipo } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";
import { codigoUsinaValido, normalizarCodigoUsina } from "@/lib/domain/usina/codigo";

export const cnpjField = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .transform((v) => {
    if (!v) return null;
    const limpo = v.replace(/\D/g, "");
    return limpo.length === 14 ? limpo : limpo.length === 0 ? null : v;
  })
  .refine(
    (v) => v === null || /^\d{14}$/.test(v),
    "CNPJ deve ter 14 dígitos"
  );

/** Código obrigatório (3 a 6 letras/números), normalizado em caixa alta — "Definir código". */
export const CODIGO_USINA_SCHEMA = z
  .string()
  .transform(normalizarCodigoUsina)
  .refine(codigoUsinaValido, "Código: 3 a 6 letras ou números");

export const USINA_FORM_SCHEMA = z.object({
  nome: z
    .string()
    .trim()
    .min(1, "Nome é obrigatório")
    .max(200, "Máximo 200 caracteres"),
  cnpj: cnpjField,
  // T-250 (DECISÃO-71 P4): 3 a 6 letras/números, único no cliente.
  codigo: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? normalizarCodigoUsina(v) : undefined))
    .refine((v) => v === undefined || codigoUsinaValido(v), "Código: 3 a 6 letras ou números"),
  razao_social: optionalString(200),
  nome_fantasia: optionalString(200),
  situacao_cadastral: optionalString(50),
  cnae_descricao: optionalString(300),
  municipio: optionalString(100),
  uf: optionalString(2),
  cep: optionalString(9),
  latitude: z.number().min(-90).max(90).optional().or(z.literal("").transform(() => null as unknown as number)),
  longitude: z.number().min(-180).max(180).optional().or(z.literal("").transform(() => null as unknown as number)),
  ativo: z.boolean().default(true),
  // Funil control-usina (2026-08-24) — destinatário do card automático de
  // saída de lote. Opcional: sem técnico, o card nasce sem responsável.
  tecnico_responsavel_id: z
    .string()
    .trim()
    .guid("Técnico inválido")
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export type UsinaFormValues = z.infer<typeof USINA_FORM_SCHEMA>;

/** Texto → número com vírgula ou ponto decimal; vazio/inválido = NaN (o zod recusa). */
const coordenada = (rotulo: string, limite: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v.trim().replace(",", ".")) : Number.NaN),
    z
      .number({ error: msgTipo(`Informe a ${rotulo}`) })
      .refine((n) => Number.isFinite(n), `Informe a ${rotulo}`)
      .refine((n) => n >= -limite && n <= limite, `${rotulo[0].toUpperCase()}${rotulo.slice(1)} de -${limite} a ${limite}`)
  );

/**
 * Coordenada da usina ("Definir localização", T-250 4b-d): as duas juntas e na faixa.
 * O banco repete a regra (CHECK `usina_coordenada_ck`, migration 0140).
 */
export const COORDENADA_USINA_SCHEMA = z.object({
  latitude: coordenada("latitude", 90),
  longitude: coordenada("longitude", 180),
});

export interface UsinaListRow {
  id: string;
  nome: string;
  codigo: string | null;
  cnpj: string | null;
  razao_social: string | null;
  situacao_cadastral: string | null;
  municipio: string | null;
  uf: string | null;
  ativo: boolean;
  tecnico_responsavel_id: string | null;
  tecnico_responsavel_nome: string | null;
}

/**
 * Lista de opção para `<select>` de usina (T-53 fatia 4).
 *
 * Morava em `lib/trecho/schema.ts` por acidente histórico — nasceu junto com o
 * form da aplicação (T-28) e nunca foi movida. Dos 5 consumidores, 4 não têm
 * relação com aplicação (lotes, nfe, fresagem, campo). Par: `listUsinas` em
 * `./queries.ts`.
 */
export interface UsinaOption {
  id: string;
  nome: string;
  cnpj: string | null;
}

/** Usina do cliente que ainda não atende a obra ativa (pode ser ligada a ela). */
export interface UsinaDisponivel extends UsinaOption {
  codigo: string | null;
}
