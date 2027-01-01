import { z, msgTipo } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";
import type { Cancelamento } from "@/lib/cancelamento/schema";

/**
 * Schema Zod de Jazidas/Pedreiras (Fase 5, plano dos 5 módulos).
 *
 * Autoridade: supabase/migrations/0042_fase5_jazidas_pedreiras.sql.
 * Ancorado em 3 fontes (2026-08-22): BD GPV (código normalizado
 * J-428B-S-116MG, campanhas, volume aproveitável), procedimento de
 * investigação de jazidas (etapas 1-4, camadas/horizontes) e estrata.studio (origem_destino —
 * campos espelhados para o export canônico de 10 colunas).
 */

const numericOptional = z
  .string()
  .trim()
  .optional()
  .or(z.literal(""))
  .transform((v) => (v ? Number(v.replace(",", ".")) : null))
  .refine((v) => v === null || Number.isFinite(v), "Valor numérico inválido");

export const JAZIDA_TIPOS = ["jazida", "pedreira", "emprestimo"] as const;
export type JazidaTipo = (typeof JAZIDA_TIPOS)[number];

export const JAZIDA_TIPO_LABEL: Readonly<Record<JazidaTipo, string>> = Object.freeze({
  jazida: "Jazida",
  pedreira: "Pedreira",
  emprestimo: "Empréstimo",
});

export const JAZIDA_CONFIANCAS = ["alta", "media", "baixa", "sem"] as const;
export type JazidaConfianca = (typeof JAZIDA_CONFIANCAS)[number];

export const JAZIDA_CONFIANCA_LABEL: Readonly<Record<JazidaConfianca, string>> =
  Object.freeze({
    alta: "Alta",
    media: "Média",
    baixa: "Baixa",
    sem: "Sem coordenada",
  });

/** Etapas do procedimento de investigação de jazidas. */
export const PONTO_ETAPAS = ["etapa_1", "etapa_2", "etapa_3", "etapa_4"] as const;
export type PontoEtapa = (typeof PONTO_ETAPAS)[number];

export const PONTO_ETAPA_LABEL: Readonly<Record<PontoEtapa, string>> = Object.freeze({
  etapa_1: "Etapa 1 — Pesquisa/pré-malha",
  etapa_2: "Etapa 2 — Investigação preliminar",
  etapa_3: "Etapa 3 — Qualificação/topografia",
  etapa_4: "Etapa 4 — Guarda de amostras",
});

// ---------------------------------------------------------------------------
// Jazida — form
// ---------------------------------------------------------------------------

export const JAZIDA_FORM_SCHEMA = z
  .object({
    codigo: z
      .string()
      .trim()
      .min(1, "Informe o código")
      .max(60, "Máximo 60 caracteres"),
    nome_curto: z
      .string()
      .trim()
      .min(1, "Informe o nome curto")
      .max(40, "Máximo 40 caracteres"),
    variacoes: optionalString(200, "Máximo 200 caracteres"),
    tipo: z.enum(JAZIDA_TIPOS),
    municipio: optionalString(120, "Máximo 120 caracteres"),
    uf: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, "UF com 2 letras (ex.: MG)")
      .or(z.literal("").transform(() => undefined))
      .optional(),
    rodovia: optionalString(20, "Máximo 20 caracteres"),
    km_ref: numericOptional.refine(
      (v) => v === null || (v >= 0 && v <= 99999),
      "KM entre 0 e 99999"
    ),
    sentido: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[NSLO]$/, "Sentido: N, S, L ou O")
      .or(z.literal("").transform(() => undefined))
      .optional(),
    latitude: z
      .number({ error: msgTipo("Informe um número") })
      .min(-90, "Latitude mínima -90")
      .max(90, "Latitude máxima 90")
      .optional(),
    longitude: z
      .number({ error: msgTipo("Informe um número") })
      .min(-180, "Longitude mínima -180")
      .max(180, "Longitude máxima 180")
      .optional(),
    confianca_localizacao: z.enum(JAZIDA_CONFIANCAS).default("sem"),
    fonte_coordenada: optionalString(200, "Máximo 200 caracteres"),
    proprietario_id: z
      .string()
      .trim()
      .guid("Fornecedor inválido")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    licenca_ambiental_numero: optionalString(80, "Máximo 80 caracteres"),
    licenca_ambiental_validade: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Data no formato AAAA-MM-DD")
      .or(z.literal("").transform(() => undefined))
      .optional(),
    volume_aproveitavel_m3: numericOptional.refine(
      (v) => v === null || v >= 0,
      "Volume não pode ser negativo"
    ),
    distancia_referencia_km: numericOptional.refine(
      (v) => v === null || v >= 0,
      "Distância não pode ser negativa"
    ),
    uso_previsto: optionalString(300, "Máximo 300 caracteres"),
    ativo: z.coerce.boolean().default(true),
  })
  .refine(
    (v) =>
      (v.latitude === undefined && v.longitude === undefined) ||
      (typeof v.latitude === "number" && typeof v.longitude === "number"),
    {
      message: "Latitude e longitude devem ser informados juntos (ambos ou nenhum).",
      path: ["latitude"],
    }
  );

export type JazidaFormValues = z.infer<typeof JAZIDA_FORM_SCHEMA>;

export interface JazidaInsertPayload {
  codigo: string;
  nome_curto: string;
  variacoes: string | null;
  tipo: JazidaTipo;
  municipio: string | null;
  uf: string | null;
  rodovia: string | null;
  km_ref: number | null;
  sentido: string | null;
  latitude: number | null;
  longitude: number | null;
  geom: { type: "Point"; coordinates: [number, number] } | null;
  confianca_localizacao: JazidaConfianca;
  fonte_coordenada: string | null;
  proprietario_id: string | null;
  licenca_ambiental_numero: string | null;
  licenca_ambiental_validade: string | null;
  volume_aproveitavel_m3: number | null;
  distancia_referencia_km: number | null;
  uso_previsto: string | null;
  ativo: boolean;
}

/** Constrói payload de insert/update — geom só quando lat/lng informadas. */
export function buildJazidaPayload(values: JazidaFormValues): JazidaInsertPayload {
  const hasGeo = values.latitude !== undefined && values.longitude !== undefined;
  return {
    codigo: values.codigo,
    nome_curto: values.nome_curto,
    variacoes: values.variacoes ?? null,
    tipo: values.tipo,
    municipio: values.municipio ?? null,
    uf: values.uf ?? null,
    rodovia: values.rodovia ?? null,
    km_ref: values.km_ref,
    sentido: values.sentido ?? null,
    latitude: values.latitude ?? null,
    longitude: values.longitude ?? null,
    geom: hasGeo
      ? {
          type: "Point",
          coordinates: [values.longitude as number, values.latitude as number],
        }
      : null,
    confianca_localizacao: values.confianca_localizacao,
    fonte_coordenada: values.fonte_coordenada ?? null,
    proprietario_id: values.proprietario_id ?? null,
    licenca_ambiental_numero: values.licenca_ambiental_numero ?? null,
    licenca_ambiental_validade: values.licenca_ambiental_validade ?? null,
    volume_aproveitavel_m3: values.volume_aproveitavel_m3,
    distancia_referencia_km: values.distancia_referencia_km,
    uso_previsto: values.uso_previsto ?? null,
    ativo: values.ativo,
  };
}

// ---------------------------------------------------------------------------
// Jazida — rows
// ---------------------------------------------------------------------------

export interface JazidaListRow {
  id: string;
  codigo: string;
  nome_curto: string;
  tipo: JazidaTipo;
  municipio: string | null;
  uf: string | null;
  km_ref: number | null;
  latitude: number | null;
  longitude: number | null;
  volume_aproveitavel_m3: number | null;
  confianca_localizacao: JazidaConfianca;
  ativo: boolean;
}

export interface JazidaDetalheRow extends JazidaListRow, Cancelamento {
  variacoes: string | null;
  rodovia: string | null;
  sentido: string | null;
  fonte_coordenada: string | null;
  proprietario_id: string | null;
  proprietario_nome: string | null;
  licenca_ambiental_numero: string | null;
  licenca_ambiental_validade: string | null;
  distancia_referencia_km: number | null;
  uso_previsto: string | null;
  criado_em: string;
}

/** Opção para o `<select>` de jazida em EstudoSoloFormPanel. */
export interface JazidaOption {
  id: string;
  codigo: string;
  nome_curto: string;
  tipo: JazidaTipo;
}

// ---------------------------------------------------------------------------
// Ponto de coleta — form
// ---------------------------------------------------------------------------

export const PONTO_COLETA_FORM_SCHEMA = z.object({
  jazida_id: z.string().guid("Jazida inválida"),
  codigo: z
    .string()
    .trim()
    .min(1, "Informe o código do ponto")
    .max(40, "Máximo 40 caracteres"),
  data_coleta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data da coleta obrigatória"),
  etapa: z.enum(PONTO_ETAPAS).optional().or(z.literal("").transform(() => undefined)),
  campanha: optionalString(120, "Máximo 120 caracteres"),
  tipo_ponto: optionalString(60, "Máximo 60 caracteres"),
  latitude: z
    .number({ error: msgTipo("Informe um número") })
    .min(-90, "Latitude mínima -90")
    .max(90, "Latitude máxima 90"),
  longitude: z
    .number({ error: msgTipo("Informe um número") })
    .min(-180, "Longitude mínima -180")
    .max(180, "Longitude máxima 180"),
  profundidade_m: numericOptional.refine(
    (v) => v === null || v >= 0,
    "Profundidade não pode ser negativa"
  ),
  nivel_agua_m: numericOptional,
  observacao: optionalString(500, "Máximo 500 caracteres"),
});

export type PontoColetaFormValues = z.infer<typeof PONTO_COLETA_FORM_SCHEMA>;

export interface PontoColetaInsertPayload {
  jazida_id: string;
  codigo: string;
  data_coleta: string;
  etapa: string | null;
  campanha: string | null;
  tipo_ponto: string | null;
  latitude: number;
  longitude: number;
  geom: { type: "Point"; coordinates: [number, number] };
  profundidade_m: number | null;
  nivel_agua_m: number | null;
  observacao: string | null;
  /** T-126: preenchidos só quando o ponto nasce dentro de uma malha Etapa 2. */
  malha_id?: string;
  papel_malha?: string;
}

export function buildPontoColetaInsert(
  values: PontoColetaFormValues
): PontoColetaInsertPayload {
  return {
    jazida_id: values.jazida_id,
    codigo: values.codigo,
    data_coleta: values.data_coleta,
    etapa: values.etapa ?? null,
    campanha: values.campanha ?? null,
    tipo_ponto: values.tipo_ponto ?? null,
    latitude: values.latitude,
    longitude: values.longitude,
    geom: { type: "Point", coordinates: [values.longitude, values.latitude] },
    profundidade_m: values.profundidade_m,
    nivel_agua_m: values.nivel_agua_m,
    observacao: values.observacao ?? null,
  };
}

export interface PontoColetaRow {
  id: string;
  jazida_id: string;
  codigo: string;
  data_coleta: string;
  etapa: PontoEtapa | null;
  campanha: string | null;
  tipo_ponto: string | null;
  latitude: number;
  longitude: number;
  profundidade_m: number | null;
  nivel_agua_m: number | null;
  observacao: string | null;
  /** T-126: null quando o ponto não pertence a uma malha formal da Etapa 2. */
  malha_id: string | null;
  papel_malha: string | null;
  camadas: PontoColetaCamadaRow[];
  fotos: PontoFotoRow[];
}

export interface PontoColetaCamadaRow {
  id: string;
  ponto_coleta_id: string;
  ordem: number;
  cota_inicial_m: number | null;
  cota_final_m: number | null;
  espessura_m: number | null;
  horizonte_aproveitavel: boolean;
  descricao: string | null;
}

export interface PontoColetaCamadaInput {
  ordem: number;
  cota_inicial_m: number | null;
  cota_final_m: number | null;
  espessura_m: number | null;
  horizonte_aproveitavel: boolean;
  descricao: string | null;
}

export interface PontoFotoRow {
  id: string;
  url: string;
  nome_arquivo: string;
}

/** Estudo de solo vinculado à jazida (histórico de caracterização). */
export interface EstudoJazidaRow {
  id: string;
  numero: string;
  nome_fonte: string;
  isc_alvo: number | null;
  ativo: boolean;
  criado_em: string;
}

/** Limite de upload de foto (mesma regra da action do T-66). */
export const FOTO_MAX_BYTES = 8 * 1024 * 1024;

/** Ponto de coleta como camada somente-leitura do mapa de sondagens (SPECS §Sondagens D6). */
export interface PontoColetaMapa {
  id: string;
  codigo: string;
  latitude: number;
  longitude: number;
  jazida_id: string;
}
