import { z } from "@/lib/zod";
import type { PapelSatelite } from "./geo";

/**
 * Malha de investigação Etapa 2 + amostras (T-126).
 *
 * `jazida_malha` agrupa os 5 poços (1 centro + 4 satélites); `amostra` é a
 * coleta física por horizonte aproveitável (`ponto_coleta_camada`), com
 * código+QR no mesmo padrão de `equipamento` (T-69, mig 0026).
 */

const textoOpcional = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.string().max(500).nullable().optional()
);

// ---------------------------------------------------------------------------
// guardarAte — Etapa 4 exige guarda de amostras "contraprova" por 1 ano.
// ---------------------------------------------------------------------------

/**
 * `data_coleta + 1 ano`. Aritmética em UTC explícito nas duas pontas
 * (`Date.UTC` na construção, `toISOString` na leitura — sempre UTC) —
 * nunca `new Date(iso)` puro nem métodos locais (`getDate`/`getMonth` sem
 * `UTC`), que é a armadilha de fuso já registrada no T-102. 29/fev em ano
 * bissexto normaliza pro dia 1/mar quando o ano de destino não é bissexto
 * (comportamento nativo do `Date`, não uma correção manual).
 */
export function calcularGuardarAte(dataColetaIso: string): string {
  const [ano, mes, dia] = dataColetaIso.split("-").map(Number);
  return new Date(Date.UTC(ano + 1, mes - 1, dia)).toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Malha
// ---------------------------------------------------------------------------

export interface JazidaMalhaRow {
  id: string;
  jazida_id: string;
  raio_m: number;
  observacao: string | null;
}

export const MALHA_FORM_SCHEMA = z.object({
  jazida_id: z.string().guid("Jazida inválida."),
  /** Prefixo dos 5 poços gerados: "{codigo_base}-CENTRO"/"-N"/"-S"/"-E"/"-W". */
  codigo_base: z.string().trim().min(1, "Código obrigatório.").max(30),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  raio_m: z.number().positive().default(30),
  data_coleta: z.string().date().optional(),
  campanha: textoOpcional,
  observacao: textoOpcional,
});

export type MalhaFormValues = z.infer<typeof MALHA_FORM_SCHEMA>;

// ---------------------------------------------------------------------------
// Amostra
// ---------------------------------------------------------------------------

export const AMOSTRA_FINALIDADES = ["ensaio", "contraprova"] as const;
export type AmostraFinalidade = (typeof AMOSTRA_FINALIDADES)[number];

export const AMOSTRA_FINALIDADE_LABEL: Readonly<Record<AmostraFinalidade, string>> = Object.freeze({
  ensaio: "Ensaio",
  contraprova: "Contraprova (guarda 1 ano)",
});

export const AMOSTRA_STATUS = ["guardada", "descartada"] as const;
export type AmostraStatus = (typeof AMOSTRA_STATUS)[number];

export const AMOSTRA_STATUS_LABEL: Readonly<Record<AmostraStatus, string>> = Object.freeze({
  guardada: "Guardada",
  descartada: "Descartada",
});

export interface AmostraRow {
  id: string;
  ponto_coleta_camada_id: string;
  codigo: string;
  massa_kg: number | null;
  numero_lacre: string | null;
  finalidade: AmostraFinalidade;
  status: AmostraStatus;
  data_coleta: string;
  data_descarte: string | null;
  motivo_descarte: string | null;
  observacao: string | null;
}

const massaOpcional = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? null : v),
  z.coerce.number().min(60, "Mínimo 60 kg (IN §Etapa 2).").nullable().optional()
);

export const AMOSTRA_FORM_SCHEMA = z.object({
  ponto_coleta_camada_id: z.string().guid("Camada inválida."),
  massa_kg: massaOpcional,
  numero_lacre: textoOpcional,
  finalidade: z.enum(AMOSTRA_FINALIDADES),
  data_coleta: z.string().date().optional(),
  observacao: textoOpcional,
});

export type AmostraFormValues = z.infer<typeof AMOSTRA_FORM_SCHEMA>;

export interface AmostraInsertPayload {
  ponto_coleta_camada_id: string;
  massa_kg: number | null;
  numero_lacre: string | null;
  finalidade: AmostraFinalidade;
  data_coleta: string | null;
  observacao: string | null;
}

export function buildAmostraPayload(values: AmostraFormValues): AmostraInsertPayload {
  return {
    ponto_coleta_camada_id: values.ponto_coleta_camada_id,
    massa_kg: values.massa_kg ?? null,
    numero_lacre: values.numero_lacre ?? null,
    finalidade: values.finalidade,
    data_coleta: values.data_coleta ?? null,
    observacao: values.observacao ?? null,
  };
}

export const DESCARTE_FORM_SCHEMA = z.object({
  amostra_id: z.string().guid(),
  data_descarte: z.string().date("Data do descarte obrigatória."),
  motivo_descarte: z
    .string()
    .trim()
    .min(1, "Motivo do descarte obrigatório.")
    .max(500),
});

export type DescarteFormValues = z.infer<typeof DESCARTE_FORM_SCHEMA>;

export type { PapelSatelite };
