import { z } from "zod";
import { isIsoDate } from "@/lib/domain/format";
import { OPCOES_CONTAMINACAO, type Contaminacao } from "@/lib/pilha/schema";

/**
 * Schema Zod do Levantamento de RAP (cubagem) — T-113.B.
 *
 * Autoridade: `supabase/migrations/0004_fase3_rap_geo.sql` (tabela
 * `levantamento_rap`) + `0071_levantamento_rap_forma_e_contaminacao.sql`
 * (colunas `forma_levantamento` + CHECK de `contaminacao`).
 *
 * Primeiro caminho de escrita real da tabela — ela existia desde 2026 (Fase
 * 3) mas nunca teve form/RPC/seed que inserisse (achado do T-106). `getPilha`
 * e `listLevantamentosByPilha` já leem "o último levantamento" pra derivar
 * volume/massa/contaminação da pilha — passam a ter dado de verdade a partir
 * daqui, sem precisar de nenhuma mudança nessas queries.
 *
 * `contaminacao` reusa o MESMO domínio de `estoque_pilha.contaminacao`
 * (T-106, `OPCOES_CONTAMINACAO`) — decisão do usuário: categórico
 * (limpo/organica/inorganica), não boolean+texto, por consistência com o
 * cadastro da pilha. `observacao` fica obrigatória quando `contaminacao` ≠
 * "limpo" (descrever a contaminação encontrada).
 *
 * `pilha_id`/`obra_id` NÃO vão no form — vêm do contexto da página
 * (`/rap/[id]`), mesmo padrão de `TANQUE_LIGANTE_FORM_SCHEMA`.
 */

export const FORMA_LEVANTAMENTO_VALUES = [
  "estimado",
  "topografia",
  "aerolevantamento_foto",
  "aerolevantamento_laser",
  "laser_mao",
] as const;
export type FormaLevantamento = (typeof FORMA_LEVANTAMENTO_VALUES)[number];

export const FORMA_LEVANTAMENTO_LABEL: Record<FormaLevantamento, string> = {
  estimado: "Estimado",
  topografia: "Topografia",
  aerolevantamento_foto: "Aerolevantamento (foto)",
  aerolevantamento_laser: "Aerolevantamento (laser)",
  laser_mao: "Laser de mão",
};

export const FORMA_LEVANTAMENTO_OPTIONS: { value: FormaLevantamento; label: string }[] =
  FORMA_LEVANTAMENTO_VALUES.map((value) => ({ value, label: FORMA_LEVANTAMENTO_LABEL[value] }));

export const LEVANTAMENTO_FORM_SCHEMA = z
  .object({
    data: z
      .string()
      .trim()
      .min(1, "Data é obrigatória")
      .refine(isIsoDate, "Use o formato AAAA-MM-DD"),
    volume_m3: z
      .number({ invalid_type_error: "Informe o volume" })
      .positive("Volume deve ser maior que zero")
      .max(999_999_999, "Volume acima do limite da coluna"),
    forma_levantamento: z.enum(FORMA_LEVANTAMENTO_VALUES, {
      errorMap: () => ({ message: "Selecione a forma de levantamento" }),
    }),
    contaminacao: z.enum(OPCOES_CONTAMINACAO, {
      errorMap: () => ({ message: "Indique se há contaminação" }),
    }),
    // `.optional().or(z.literal(""))` sozinho NÃO normaliza "" → undefined:
    // o schema-base (`z.string().trim().max()`) já aceita string vazia (sem
    // `.min(1)`), então o `.or()` nunca dispara — mesma armadilha documentada
    // em `optionalString` de `lib/pilha/schema.ts` (achada no T-107).
    // Preprocess resolve antes do resto da cadeia rodar.
    observacao: z.preprocess(
      (v) => (v === "" ? undefined : v),
      z.string().trim().max(2000, "Máximo 2000 caracteres").optional()
    ),
  })
  .refine((v) => v.contaminacao === "limpo" || !!v.observacao, {
    message: "Descreva a contaminação encontrada",
    path: ["observacao"],
  });

export type LevantamentoFormValues = z.infer<typeof LEVANTAMENTO_FORM_SCHEMA>;

export interface LevantamentoInsertPayload {
  pilha_id: string;
  obra_id: string;
  data: string;
  volume_m3: number;
  forma_levantamento: FormaLevantamento;
  contaminacao: Contaminacao;
  observacao: string | null;
}

export function buildLevantamentoInsert(
  values: LevantamentoFormValues,
  pilhaId: string,
  obraId: string
): LevantamentoInsertPayload {
  return {
    pilha_id: pilhaId,
    obra_id: obraId,
    data: values.data,
    volume_m3: values.volume_m3,
    forma_levantamento: values.forma_levantamento,
    contaminacao: values.contaminacao,
    observacao: values.observacao ?? null,
  };
}

