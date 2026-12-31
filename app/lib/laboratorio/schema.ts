/**
 * Schema Zod do Laboratório (T-72).
 *
 * Autoridade: supabase/migrations/0027_t72_laboratorio.sql (tabelas
 * `laboratorio` + `obra_laboratorio` + `laboratorio_tipo_ensaio`).
 *
 * `tenant_id`/`criado_por` não vão no form — injetados pela action.
 */

import { z, msgTipo } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";
import { cnpjField } from "@/lib/empreiteira/schema";

export const LABORATORIO_TIPOS_DONO = ["concessionaria", "empreiteira"] as const;
export type LaboratorioTipoDono = (typeof LABORATORIO_TIPOS_DONO)[number];

export const LABORATORIO_TIPO_DONO_LABEL: Readonly<Record<LaboratorioTipoDono, string>> =
  Object.freeze({
    concessionaria: "Concessionária (cliente)",
    empreiteira: "Empreiteira",
  });

export const LABORATORIO_FORM_SCHEMA = z.object({
  nome: z.string().trim().min(1, "Nome é obrigatório").max(200),
  cnpj: cnpjField,
  tipo_dono: z.enum(LABORATORIO_TIPOS_DONO).default("concessionaria"),
  empreiteira_id: z
    .string()
    .trim()
    .guid()
    .optional()
    .or(z.literal("").transform(() => null as unknown as string)),
  endereco: optionalString(300),
  municipio: optionalString(100),
  uf: optionalString(2),
  latitude: z
    .number({ error: msgTipo("Informe um número") })
    .min(-90, "Latitude mínima -90")
    .max(90, "Latitude máxima 90")
    .optional()
    .or(z.literal("").transform(() => null as unknown as number)),
  longitude: z
    .number({ error: msgTipo("Informe um número") })
    .min(-180, "Longitude mínima -180")
    .max(180, "Longitude máxima 180")
    .optional()
    .or(z.literal("").transform(() => null as unknown as number)),
  contato_nome: optionalString(200),
  contato_email: z
    .string()
    .trim()
    .email("E-mail inválido")
    .max(200)
    .optional()
    .or(z.literal("").transform(() => null as unknown as string)),
  contato_tel: optionalString(30),
  ativo: z.coerce.boolean().default(true),
  tipos_ensaio: z.array(z.string().trim().min(1)).default([]),
}).refine(
  (v) =>
    (v.latitude == null && v.longitude == null) ||
    (typeof v.latitude === "number" && typeof v.longitude === "number"),
  {
    message: "Latitude e longitude devem ser informados juntos (ambos ou nenhum).",
    path: ["latitude"],
  },
);

export type LaboratorioFormValues = z.infer<typeof LABORATORIO_FORM_SCHEMA>;

/** Linha de `laboratorio_responsaveis` (0259). `vale` falso: marcado que perdeu o papel ou a ligação. */
export interface ResponsavelLaboratorio {
  user_id: string;
  nome: string;
  marcado: boolean;
  funcao: string | null;
  vale: boolean;
}

export interface LaboratorioListRow {
  id: string;
  nome: string;
  cnpj: string | null;
  tipo_dono: LaboratorioTipoDono;
  municipio: string | null;
  uf: string | null;
  ativo: boolean;
}

export interface LaboratorioDetalheRow extends LaboratorioListRow {
  empreiteira_id: string | null;
  empreiteira_nome: string | null;
  endereco: string | null;
  latitude: number | null;
  longitude: number | null;
  contato_nome: string | null;
  contato_email: string | null;
  contato_tel: string | null;
  criado_em: string;
  tipos_ensaio: readonly string[];
  obras_habilitadas: readonly { obra_id: string; obra_nome: string; ativa: boolean }[];
}
