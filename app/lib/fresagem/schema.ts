import { z } from "zod";
import { isIsoDate } from "@/lib/domain/format";
import { PLACA_REGEX, PLACA_MENSAGEM, normalizarPlaca } from "@/lib/domain/placa";
import {
  TRECHO_BASE_FIELDS,
  trechoKmRefine,
  buildTrechoInsert,
  type TrechoInsertPayload,
} from "@/lib/trecho/schema";

/**
 * Schema Zod de Fresagem (Fase 2, plano dos 5 módulos).
 *
 * Autoridade: supabase/migrations/0038_fase2_fresagem.sql (`fresagem_registro`)
 * + 0056 (T-96: `hora` + destino polimórfico pátio/usina).
 * Reusa `TRECHO_BASE_FIELDS`/`buildTrechoInsert` (T-28/T-29 foundation) para
 * o local de origem (km/intervalo+coordenada) — mesmo padrão de
 * `pavimento_dimensionamento` (T-68): insere uma linha `trecho` nova a cada
 * registro de fresagem.
 *
 * Placa do caminhão: aceita formato antigo (AAA9999) e Mercosul (AAA9A99),
 * sempre maiúsculo, sem espaço/hífen — validação só no zod (comentário na
 * migration 0038), o DB só exige NOT NULL.
 *
 * Destino (T-96): logística às vezes leva o fresado direto pra usina, sem
 * pátio intermediário — `destino_tipo` ("patio"|"usina") dirige qual campo
 * é obrigatório, espelhando o CHECK exclusivo de 0056.
 */

export const FRESAGEM_FORM_SCHEMA = TRECHO_BASE_FIELDS.extend({
  empreiteira_id: z.string().trim().uuid("Selecione a empreiteira"),
  equipamento_id: z.string().trim().uuid("Selecione o equipamento"),
  destino_tipo: z.enum(["patio", "usina"], { errorMap: () => ({ message: "Selecione o destino" }) }),
  patio_id: z.string().trim().uuid().optional().or(z.literal("")),
  usina_id: z.string().trim().uuid().optional().or(z.literal("")),
  data: z
    .string()
    .trim()
    .min(1, "Data é obrigatória")
    .refine(isIsoDate, "Use o formato AAAA-MM-DD"),
  hora: z
    .string()
    .trim()
    .min(1, "Hora é obrigatória")
    .regex(/^\d{2}:\d{2}$/, "Use o formato HH:MM"),
  volume_m3: z
    .number({ invalid_type_error: "Volume deve ser numérico" })
    .positive("Volume deve ser > 0")
    .max(100_000, "Volume máximo: 100.000 m³"),
  largura_m: z
    .number({ invalid_type_error: "Largura deve ser numérica" })
    .positive("Largura deve ser > 0")
    .max(50, "Largura máxima: 50 m"),
  placa_caminhao: z
    .string()
    .transform(normalizarPlaca)
    .refine((p) => PLACA_REGEX.test(p), PLACA_MENSAGEM),
  observacao: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
})
  .refine(trechoKmRefine, {
    message: "KM final deve ser maior ou igual ao inicial",
    path: ["km_final"],
  })
  .refine((v) => v.destino_tipo !== "patio" || !!v.patio_id, {
    message: "Selecione o pátio de destino",
    path: ["patio_id"],
  })
  .refine((v) => v.destino_tipo !== "usina" || !!v.usina_id, {
    message: "Selecione a usina de destino",
    path: ["usina_id"],
  });

export type FresagemFormValues = z.infer<typeof FRESAGEM_FORM_SCHEMA>;

export interface FresagemInsertPayload {
  trecho_id: string;
  empreiteira_id: string;
  equipamento_id: string;
  patio_id: string | null;
  usina_id: string | null;
  data: string;
  hora: string;
  volume_m3: number;
  largura_m: number;
  placa_caminhao: string;
  observacao: string | null;
  obra_id: string;
}

/**
 * Schema de edição — só os campos operacionais (volume/largura/placa/
 * observação). Origem/empreiteira/equipamento/pátio são estruturais e não
 * editáveis por este form (mudar de trecho/pátio é um registro novo, não
 * uma correção do mesmo evento).
 */
export const FRESAGEM_UPDATE_SCHEMA = z.object({
  volume_m3: z
    .number({ invalid_type_error: "Volume deve ser numérico" })
    .positive("Volume deve ser > 0")
    .max(100_000, "Volume máximo: 100.000 m³"),
  largura_m: z
    .number({ invalid_type_error: "Largura deve ser numérica" })
    .positive("Largura deve ser > 0")
    .max(50, "Largura máxima: 50 m"),
  placa_caminhao: z
    .string()
    .transform(normalizarPlaca)
    .refine((p) => PLACA_REGEX.test(p), PLACA_MENSAGEM),
  observacao: z
    .string()
    .trim()
    .max(2000, "Máximo 2000 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
});
export type FresagemUpdateValues = z.infer<typeof FRESAGEM_UPDATE_SCHEMA>;

export function buildFresagemInsert(
  values: FresagemFormValues,
  trechoId: string,
  obraId: string
): FresagemInsertPayload {
  return {
    trecho_id: trechoId,
    empreiteira_id: values.empreiteira_id,
    equipamento_id: values.equipamento_id,
    patio_id: values.destino_tipo === "patio" ? values.patio_id || null : null,
    usina_id: values.destino_tipo === "usina" ? values.usina_id || null : null,
    data: values.data,
    hora: values.hora,
    volume_m3: values.volume_m3,
    largura_m: values.largura_m,
    placa_caminhao: values.placa_caminhao,
    observacao: values.observacao ?? null,
    obra_id: obraId,
  };
}

export type { TrechoInsertPayload };
export { buildTrechoInsert };

/** Row da listagem — junta `fresagem_registro` + trecho + empreiteira/equipamento/destino (pátio OU usina). */
export interface FresagemRow {
  id: string;
  data: string;
  hora: string | null;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  empreiteira_nome: string;
  equipamento_codigo: string;
  destino_nome: string;
  volume_m3: number;
  largura_m: number;
  placa_caminhao: string;
  criado_em: string;
}

/** Detalhe completo — estende a row da listagem com observação + auditoria. */
export interface FresagemDetail extends FresagemRow {
  trecho_id: string;
  empreiteira_id: string;
  equipamento_id: string;
  patio_id: string | null;
  usina_id: string | null;
  observacao: string | null;
  sentido: string;
  pista: string;
  faixa: string;
  latitude: number;
  longitude: number;
  criado_por_nome: string | null;
  atualizado_em: string;
}

