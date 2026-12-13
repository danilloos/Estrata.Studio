import { z } from "zod";
import { isOneOf } from "@/lib/domain/lista";

/**
 * Catálogos canônicos de insumo (T-91, 2026-08-27): ligantes/emulsões
 * (nomenclatura ANP) + materiais pétreos (densidades padrão, reuso
 * estrata.studio). Nome padronizado evita grafia divergente que atrapalha
 * filtro/consolidação (ex.: cálculo de estoque) — só platform_admin edita.
 *
 * Autoridade: `supabase/migrations/0053_insumos_canonicos.sql`.
 */

export type LiganteCategoria =
  | "cap_convencional"
  | "cap_modificado_polimero"
  | "cap_modificado_borracha"
  | "asfalto_diluido"
  | "emulsao_convencional"
  | "emulsao_modificada";

export const LIGANTE_CATEGORIAS: readonly LiganteCategoria[] = [
  "cap_convencional",
  "cap_modificado_polimero",
  "cap_modificado_borracha",
  "asfalto_diluido",
  "emulsao_convencional",
  "emulsao_modificada",
] as const;

export const LIGANTE_CATEGORIA_LABEL: Readonly<Record<LiganteCategoria, string>> =
  Object.freeze({
    cap_convencional: "CAP convencional",
    cap_modificado_polimero: "CAP modificado por polímero",
    cap_modificado_borracha: "CAP modificado por borracha",
    asfalto_diluido: "Asfalto diluído",
    emulsao_convencional: "Emulsão convencional",
    emulsao_modificada: "Emulsão modificada",
  });

export function isLiganteCategoria(v: string): v is LiganteCategoria {
  return isOneOf(LIGANTE_CATEGORIAS, v);
}

export interface LiganteCatalogoRow {
  id: string;
  codigo: string;
  nome: string;
  categoria: LiganteCategoria;
  nome_anp_oficial: string | null;
  descricao_padrao: string | null;
  norma_referencia: string | null;
  url_referencia: string | null;
  ativo: boolean;
  criado_em: string;
}

export type MaterialPetreoCategoria = "petreo" | "solo_nobre" | "reciclado_rap";

export const MATERIAL_PETREO_CATEGORIAS: readonly MaterialPetreoCategoria[] = [
  "petreo",
  "solo_nobre",
  "reciclado_rap",
] as const;

export const MATERIAL_PETREO_CATEGORIA_LABEL: Readonly<
  Record<MaterialPetreoCategoria, string>
> = Object.freeze({
  petreo: "Pétreo",
  solo_nobre: "Solo nobre",
  reciclado_rap: "Reciclado (RAP)",
});

export function isMaterialPetreoCategoria(v: string): v is MaterialPetreoCategoria {
  return isOneOf(MATERIAL_PETREO_CATEGORIAS, v);
}

export interface MaterialPetreoRow {
  id: string;
  codigo: string;
  nome: string;
  categoria: MaterialPetreoCategoria;
  densidade_solta_t_m3: number | null;
  densidade_compactada_t_m3: number | null;
  densidade_real_t_m3: number | null;
  descricao_padrao: string | null;
  norma_referencia: string | null;
  url_referencia: string | null;
  ativo: boolean;
  criado_em: string;
}

// ----------------------------------------------------------------------------
// Zod — forms de cadastro/edição (platform_admin)
// ----------------------------------------------------------------------------

/** T-224 F4 (B-19): a URL vira link na tela — só `http`/`https` (nada de `javascript:`/`data:`). */
const URL_REFERENCIA = z
  .string()
  .trim()
  .url("URL inválida")
  .refine((u) => /^https?:\/\//i.test(u), "Use um endereço que comece com http:// ou https://")
  .optional()
  .or(z.literal("").transform(() => undefined));

export const LIGANTE_FORM_SCHEMA = z.object({
  id: z.string().uuid().optional(),
  codigo: z.string().trim().min(1, "Informe o código").max(50),
  nome: z.string().trim().min(1, "Informe o nome").max(200),
  categoria: z.enum(LIGANTE_CATEGORIAS as [LiganteCategoria, ...LiganteCategoria[]], {
    errorMap: () => ({ message: "Selecione a categoria" }),
  }),
  nome_anp_oficial: z.string().trim().max(200).optional().or(z.literal("").transform(() => undefined)),
  descricao_padrao: z.string().trim().max(500).optional().or(z.literal("").transform(() => undefined)),
  norma_referencia: z.string().trim().max(200).optional().or(z.literal("").transform(() => undefined)),
  url_referencia: URL_REFERENCIA,
  ativo: z.boolean().default(true),
});

export type LiganteFormValues = z.infer<typeof LIGANTE_FORM_SCHEMA>;

export const MATERIAL_PETREO_FORM_SCHEMA = z.object({
  id: z.string().uuid().optional(),
  codigo: z.string().trim().min(1, "Informe o código").max(50),
  nome: z.string().trim().min(1, "Informe o nome").max(200),
  categoria: z.enum(
    MATERIAL_PETREO_CATEGORIAS as [MaterialPetreoCategoria, ...MaterialPetreoCategoria[]],
    { errorMap: () => ({ message: "Selecione a categoria" }) }
  ),
  densidade_solta_t_m3: z.number().positive().max(9.999).optional(),
  densidade_compactada_t_m3: z.number().positive().max(9.999).optional(),
  densidade_real_t_m3: z.number().positive().max(9.999).optional(),
  descricao_padrao: z.string().trim().max(500).optional().or(z.literal("").transform(() => undefined)),
  norma_referencia: z.string().trim().max(200).optional().or(z.literal("").transform(() => undefined)),
  url_referencia: URL_REFERENCIA,
  ativo: z.boolean().default(true),
});

export type MaterialPetreoFormValues = z.infer<typeof MATERIAL_PETREO_FORM_SCHEMA>;
