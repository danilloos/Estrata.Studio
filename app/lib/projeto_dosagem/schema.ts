/**
 * Schema Zod do Projeto de Dosagem CBUQ (T-98 item 5 — CRUD /estudos/dosagem).
 *
 * Autoridade: supabase/migrations/0058_projeto_dosagem_componentes.sql
 *   - tabela `projeto_dosagem` (mestre, por projeto/concessão)
 *   - tabela `projeto_dosagem_componente` (detail 1:N, classe + XOR
 *     ligante XOR material petreo + percentual)
 *   - trigger `fn_dosagem_recalc_teores` (teor_ligante_alvo/teor_rap_alvo são
 *     CACHE recalculado pelo banco — o form NÃO os envia)
 *
 * `mistura_tipo` e `status` espelham os CHECKs da tabela (7 e 4 valores).
 */

import { z, msgTipo } from "@/lib/zod";
import { CURVA_SCHEMA, type CurvaProjeto } from "./curva";

// ----------------------------------------------------------------------------
// Constantes (espelham CHECKs do mig 0058 / migrations anteriores)
// ----------------------------------------------------------------------------

export const COMPONENTE_CLASSES = [
  "AGREGADO",
  "CAP",
  "EMULSAO",
  "RAP",
  "OUTRO",
] as const;

export type ComponenteClasse = (typeof COMPONENTE_CLASSES)[number];

/** Classes que contam no teor_ligante_alvo — mesma regra do trigger. */
export const CLASSES_LIGANTE = ["CAP", "EMULSAO"] as const;

export const COMPONENTE_CLASSE_LABELS: Record<ComponenteClasse, string> = {
  AGREGADO: "Agregado",
  CAP: "CAP (ligante)",
  EMULSAO: "Emulsão (ligante)",
  RAP: "RAP",
  OUTRO: "Outro",
};

export const MISTURA_TIPO_OPTIONS = [
  { value: "cbuq_tradicional", label: "CBUQ tradicional" },
  { value: "cbuq_cap_pol", label: "CBUQ CAP Polímero" },
  { value: "cbuq_borracha", label: "CBUQ borracha" },
  { value: "wma", label: "WMA (morna)" },
  { value: "microrevestimento", label: "Micro-revestimento" },
  { value: "tratamento_superficial", label: "Tratamento superficial" },
  { value: "pmq", label: "PMQ (pré-misturado)" },
] as const;

export type MisturaTipo = (typeof MISTURA_TIPO_OPTIONS)[number]["value"];

const uuidOptional = z
  .string()
  .trim()
  .guid("Seleção inválida")
  .optional()
  .or(z.literal("").transform(() => undefined));

// ----------------------------------------------------------------------------
// Sub-schema: componente (grid editável useFieldArray)
// ----------------------------------------------------------------------------

/**
 * Schema de um componente da dosagem.
 *
 * XOR `pdc_material_exclusivo`: CAP/EMULSAO exigem `ligante_id`; as demais
 * classes exigem `material_petreo_id`. Nunca ambos.
 */
export const COMPONENTE_SCHEMA = z
  .object({
    classe: z.enum(COMPONENTE_CLASSES),
    ligante_id: uuidOptional,
    material_petreo_id: uuidOptional,
    percentual: z
      .number({ error: msgTipo("Percentual deve ser numérico") })
      .positive("Percentual deve ser > 0")
      .max(100, "Percentual máximo: 100%"),
    origem_id: uuidOptional,
  })
  .superRefine((c, ctx) => {
    const isLigante = (CLASSES_LIGANTE as readonly string[]).includes(c.classe);
    if (isLigante) {
      if (!c.ligante_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ligante_id"],
          message: "Selecione o ligante para classes CAP/Emulsão",
        });
      }
      if (c.material_petreo_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["material_petreo_id"],
          message: "Classe de ligante não aceita material pétreo",
        });
      }
    } else {
      if (!c.material_petreo_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["material_petreo_id"],
          message: "Selecione o material pétreo",
        });
      }
      if (c.ligante_id) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["ligante_id"],
          message: "Somente CAP/Emulsão aceitam ligante",
        });
      }
    }
  });

export type ComponenteFormValues = z.infer<typeof COMPONENTE_SCHEMA>;

// ----------------------------------------------------------------------------
// Form schema — mestre + componentes
// ----------------------------------------------------------------------------

export const DOSAGEM_FORM_SCHEMA = z.object({
  numero: z.string().trim().min(1, "Número é obrigatório").max(60),
  tipo_ligante: z
    .string()
    .trim()
    .min(1, "Tipo de ligante é obrigatório")
    .max(120),
  faixa: z
    .string()
    .trim()
    .max(60)
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  temperatura_alvo: z
    .number({ error: msgTipo("Temperatura deve ser numérica") })
    .positive("Temperatura deve ser > 0")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  mistura_tipo: z
    .enum(MISTURA_TIPO_OPTIONS.map((o) => o.value) as [MisturaTipo, ...MisturaTipo[]])
    .optional()
    .or(z.literal("").transform(() => undefined)),
  ativo: z.boolean().default(true),
  componentes: z
    .array(COMPONENTE_SCHEMA)
    .min(1, "Adicione pelo menos um componente"),
  /** T-245: curva granulométrica de projeto (% passante por peneira); opcional, parcial vale no rascunho. */
  curva: CURVA_SCHEMA.default({}),
});

export type DosagemFormValues = z.infer<typeof DOSAGEM_FORM_SCHEMA>;

// ----------------------------------------------------------------------------
// Payload de insert — componentes
// ----------------------------------------------------------------------------

/** Row de insert para `projeto_dosagem_componente` (buildComponentesInsert). */
export interface ComponenteInsertPayload {
  tenant_id: string;
  dosagem_id: string;
  classe: ComponenteClasse;
  ligante_id: string | null;
  material_petreo_id: string | null;
  percentual: number;
  origem_id: string | null;
  ordem: number;
}

/**
 * Constrói as rows de insert dos componentes.
 *
 * `ordem` = posição no grid (1..n) — o trigger usa a menor ordem entre
 * CAP/EMULSAO para preencher `projeto_dosagem.ligante_id`.
 */
export function buildComponentesInsert(
  values: DosagemFormValues,
  dosagemId: string,
  tenantId: string
): ComponenteInsertPayload[] {
  return values.componentes.map((c, i) => ({
    tenant_id: tenantId,
    dosagem_id: dosagemId,
    classe: c.classe,
    ligante_id: c.ligante_id ?? null,
    material_petreo_id: c.material_petreo_id ?? null,
    percentual: c.percentual,
    origem_id: c.origem_id ?? null,
    ordem: i + 1,
  }));
}

// ----------------------------------------------------------------------------
// Helpers de teores (espelham fn_dosagem_recalc_teores para exibição live)
// ----------------------------------------------------------------------------

/** Entrada mínima para cálculo de teores (classe + percentual). */
export interface TeorInput {
  classe: string;
  percentual: number;
}

/** Soma bruta dos percentuais (exibição "soma do traço"). */
export function somaPercentuais(comps: TeorInput[]): number {
  return comps.reduce((acc, c) => acc + c.percentual, 0);
}

/**
 * Teores derivados dos componentes — espelha o trigger do banco:
 *   teor_ligante_alvo = Σ percentual (CAP + EMULSAO)
 *   teor_rap_alvo     = Σ percentual (RAP)
 *
 * Usado apenas para exibição live no form; a verdade persistida é do trigger.
 */
export function teoresCalculados(comps: TeorInput[]): {
  teorLigante: number;
  teorRap: number;
} {
  let teorLigante = 0;
  let teorRap = 0;
  for (const c of comps) {
    if ((CLASSES_LIGANTE as readonly string[]).includes(c.classe)) {
      teorLigante += c.percentual;
    } else if (c.classe === "RAP") {
      teorRap += c.percentual;
    }
  }
  return { teorLigante, teorRap };
}

// ----------------------------------------------------------------------------
// Tipos de leitura (queries → UI)
// ----------------------------------------------------------------------------

export interface DosagemListRow {
  id: string;
  numero: string;
  tipo_ligante: string;
  faixa: string | null;
  teor_ligante_alvo: number;
  teor_rap_alvo: number;
  mistura_tipo: MisturaTipo | null;
  status: string;
  ativo: boolean;
}

export interface ComponenteRow {
  id: string;
  classe: ComponenteClasse;
  ligante_id: string | null;
  material_petreo_id: string | null;
  percentual: number;
  origem_id: string | null;
  ordem: number;
}

export interface DosagemDetalhe {
  id: string;
  /** Projeto dono da dosagem (a dosagem não tem obra). */
  project_id: string;
  numero: string;
  tipo_ligante: string;
  faixa: string | null;
  teor_ligante_alvo: number;
  teor_rap_alvo: number;
  temperatura_alvo: number | null;
  mistura_tipo: MisturaTipo | null;
  status: string;
  ativo: boolean;
  criado_em: string;
  aprovado_por: string | null;
  aprovado_em: string | null;
  justificativa: string | null;
  componentes: ComponenteRow[];
  /** T-245: % passante por peneira da série da DNIT 031/2024-ES. */
  curva: CurvaProjeto;
}
