import { z, msgTipo } from "@/lib/zod";
import {
  ETAPA_SERVICO_LABEL,
  ETAPAS_SERVICO,
  isEtapaServico,
  isProducaoUnidade,
  type EtapaServico,
  type ProducaoUnidade,
  type TrechoFaixa,
  type TrechoPista,
  type TrechoSentido,
} from "../status";
import { TRECHO_BASE_FIELDS, trechoKmRefine } from "../schema";

/**
 * Schema de Produção por Etapa (T-29) — fatia 4 do T-53.
 *
 * Vertical slice ao lado de `producao/queries.ts` (fatia 1).
 */

// ----------------------------------------------------------------------------
// T-29 form schema — PRODUCAO_ETAPA_FORM_SCHEMA
// ----------------------------------------------------------------------------

/** Valor unitário em reais: usado no formulário de lançamento e no "Informar valor" da lista. */
export const VALOR_UNITARIO_NUMERO = z
  .number({ error: msgTipo("Valor unitário deve ser numérico") })
  .nonnegative("Valor unitário deve ser ≥ 0")
  .max(1_000_000, "Valor unitário máximo: 1.000.000")
  // O banco (`producao_definir_valor`) recusa mais de 2 casas; tolerância para o ruído de ponto flutuante.
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Valor unitário aceita no máximo 2 casas decimais");

/**
 * Schema do form de Produção por Etapa (T-29).
 *
 * `periodo_medicao_id` e `empreiteira_id` vêm do período selecionado na
 * listagem (não do input direto do form) — mas estão no schema para validação
 * no submit do form.
 *
 * `etapa_outro_descricao` é obrigatório quando `etapa_servico='outro'`
 * (CHECK constraint `pe_outro_descricao` no DB — espelhado aqui para validar
 * antes do INSERT).
 */
export const PRODUCAO_ETAPA_FORM_SCHEMA = TRECHO_BASE_FIELDS.extend({
  periodo_medicao_id: z.string().trim().guid("Período de medição inválido"),
  empreiteira_id: z.string().trim().guid("Empreiteira inválida"),
  etapa_servico: z
    .string()
    .trim()
    .min(1, "Etapa de serviço é obrigatória")
    .refine(isEtapaServico, "Etapa inválida"),
  etapa_outro_descricao: z
    .string()
    .trim()
    .max(200, "Máximo 200 caracteres")
    .transform((v) => (v === "" ? undefined : v))
    .optional(),
  quantidade: z
    .number({ error: msgTipo("Quantidade deve ser numérica") })
    .positive("Quantidade deve ser > 0")
    .max(10_000_000, "Quantidade máxima: 10.000.000"),
  unidade: z
    .string()
    .trim()
    .min(1, "Unidade é obrigatória")
    .refine(isProducaoUnidade, "Unidade inválida"),
  valor_unitario: VALOR_UNITARIO_NUMERO.optional().or(z.literal("").transform(() => undefined)),
})
  .refine(trechoKmRefine, {
    message: "KM final deve ser maior ou igual ao inicial",
    path: ["km_final"],
  })
  .refine(
    (d) =>
      d.etapa_servico !== "outro" ||
      (!!d.etapa_outro_descricao && d.etapa_outro_descricao.trim().length > 0),
    {
      message: "Descreva a etapa quando selecionar 'Outro'",
      path: ["etapa_outro_descricao"],
    }
  );

export type ProducaoEtapaFormValues = z.infer<
  typeof PRODUCAO_ETAPA_FORM_SCHEMA
>;

/**
 * Payload de insert para `producao_etapa`.
 *
 * `trecho_id` vem do primeiro insert (em queries.createProducaoEtapa).
 */
export interface ProducaoEtapaInsertPayload {
  trecho_id: string;
  periodo_medicao_id: string;
  empreiteira_id: string;
  etapa_servico: EtapaServico;
  etapa_outro_descricao: string | null;
  quantidade: number;
  unidade: ProducaoUnidade;
  valor_unitario: number | null;
  obra_id: string;
}

/**
 * Constrói payload para insert em `producao_etapa`.
 */
export function buildProducaoInsert(
  values: ProducaoEtapaFormValues,
  trechoId: string,
  obraId: string
): ProducaoEtapaInsertPayload {
  return {
    trecho_id: trechoId,
    periodo_medicao_id: values.periodo_medicao_id,
    empreiteira_id: values.empreiteira_id,
    etapa_servico: values.etapa_servico,
    etapa_outro_descricao:
      values.etapa_servico === "outro"
        ? (values.etapa_outro_descricao ?? null)
        : null,
    quantidade: values.quantidade,
    unidade: values.unidade,
    valor_unitario: values.valor_unitario ?? null,
    obra_id: obraId,
  };
}

export interface ProducaoEtapaRow {
  id: string;
  periodo_medicao_id: string;
  trecho_id: string;
  rodovia: string;
  km_inicial: number;
  km_final: number;
  sentido: TrechoSentido;
  pista: TrechoPista;
  /** Nulo quando o trecho não tem faixa (pontual): a consulta não inventa uma. */
  faixa: TrechoFaixa | null;
  latitude: number;
  longitude: number;
  empreiteira_id: string;
  empreiteira_nome: string;
  etapa_servico: EtapaServico;
  etapa_outro_descricao: string | null;
  quantidade: number;
  unidade: ProducaoUnidade;
  valor_unitario: number | null;
  observacao: string | null;
  criado_em: string;
}

/**
 * Row de período de medição para a listagem T-29.
 *
 * JOIN:
 *   - empreiteira (nome_fantasia — para exibição na tabela)
 *   - COUNT(producao_etapa) AS qtd_etapas (subtotal)
 */
export interface ProducaoKpis {
  total_etapas: number;
  quantidade_total: Record<ProducaoUnidade, number>;
  valor_total: number | null;
}

export const PRODUCAO_KPIS_ZERO: ProducaoKpis = {
  total_etapas: 0,
  quantidade_total: { m3: 0, m2: 0, t: 0, ml: 0 },
  valor_total: null,
};

// ----------------------------------------------------------------------------
// Filtros T-29 (SegmentedControl por etapa_servico)
// ----------------------------------------------------------------------------

export const ETAPA_SERVICO_FILTER_VALUES = [
  "todos",
  ...ETAPAS_SERVICO,
] as const;
export type EtapaServicoFilterValue =
  (typeof ETAPA_SERVICO_FILTER_VALUES)[number];

export const ETAPA_SERVICO_FILTER_OPTIONS: {
  value: EtapaServicoFilterValue;
  label: string;
}[] = [
  { value: "todos", label: "Todas" },
  ...ETAPAS_SERVICO.map((v) => ({
    value: v as EtapaServicoFilterValue,
    label: ETAPA_SERVICO_LABEL[v],
  })),
];
