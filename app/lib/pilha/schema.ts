import { z, msgTipo } from "@/lib/zod";
import { optionalString } from "@/lib/form/optional-string";
import type { StatusBadgeStatus } from "@/lib/domain/types";
import type { Cancelamento } from "@/lib/cancelamento/schema";

/**
 * Schema Zod da Pilha de RAP (T-19).
 *
 * Autoridade: schema SQL em
 * supabase/migrations/0004_fase3_rap_geo.sql (tabela `estoque_pilha`) +
 * 0011_introduce_obra.sql (retrofit `obra_id` substitui `project_id`) +
 * 0057_fusao_rap_patio_fresado.sql (T-97 Parte A: `usina_id` + geo-auditoria
 * + `criado_por`, absorvidos de `patio_fresado` — pilha de RAP e pátio de
 * fresado são a mesma entidade real).
 *
 * Campos NOT NULL no DB: nome, obra_id, tenant_id. Os demais são nullable.
 * `tenant_id` NÃO vem do form — injetado pelo RPC `create_pilha()` via
 * `current_tenant_id()` (security definer). Aceitar tenant_id do form seria
 * ataque de troca de tenant (mesma lógica de NF-e em `lib/nfe/schema.ts`).
 *
 * `obra_id` é hidden no form (preenchido pela action a partir do cookie
 * `pavicycle_obra_id`).
 *
 * Refine lat/lng: ambos ou nenhum. O RPC também valida isso server-side
 * (SQLSTATE 23514), mas falhar cedo no client economiza round-trip.
 *
 * `usina_id` opcional: pilha avulsa na rodovia (null) OU baia dentro de uma
 * usina (setado) — mesmo padrão que `patio_fresado.usina_id` tinha antes da
 * fusão.
 */

const OPCOES_SENTIDO = ["crescente", "decrescente", "ambos"] as const;
const OPCOES_CERCA_TELA = ["sem_protecao", "telada", "cercada"] as const;
const OPCOES_TIPO_ESTOQUE = ["definitivo", "temporario"] as const;
/**
 * T-106: contaminação vira domínio fechado (CHECK na 0069), não rótulo livre.
 * Ordem = do melhor pro pior, usada tal qual nos selects.
 */
export const OPCOES_CONTAMINACAO = ["limpo", "organica", "inorganica"] as const;
export type Contaminacao = (typeof OPCOES_CONTAMINACAO)[number];

/**
 * `<input type="number">` vazio com `valueAsNumber` do react-hook-form
 * entrega **NaN**, não undefined — e `z.number().optional()` rejeita NaN.
 * Sem este preprocess, um campo numérico opcional em branco trava o submit
 * inteiro (era o caso de latitude/longitude: cadastrar pilha sem coordenada
 * não passava do client, apesar do schema declarar o par como opcional).
 */
const semNaN = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (v) => (typeof v === "number" && Number.isNaN(v) ? undefined : v),
    schema
  );

/** Helper: percentual 0-100 opcional (campos de qualidade do RAP, T-106). */
const percentualOpcional = (msg: string) =>
  semNaN(
    z
      .number({ error: msgTipo("Informe um número") })
      .min(0, msg)
      .max(100, msg)
      .optional()
  );

export const PILHA_FORM_SCHEMA = z
  .object({
    nome: z
      .string()
      .trim()
      .min(1, "Informe o nome da pilha")
      .max(140, "Máximo 140 caracteres"),
    usina_id: z
      .string()
      .trim()
      .guid("Usina inválida")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    rodovia: optionalString(60, "Máximo 60 caracteres"),
    km: optionalString(30, "Máximo 30 caracteres"),
    municipio: optionalString(80, "Máximo 80 caracteres"),
    sentido: z
      .enum(OPCOES_SENTIDO)
      .optional()
      .or(z.literal("").transform(() => undefined)),
    cerca_tela: z
      .enum(OPCOES_CERCA_TELA)
      .optional()
      .or(z.literal("").transform(() => undefined)),
    tipo_estoque: z
      .enum(OPCOES_TIPO_ESTOQUE)
      .optional()
      .or(z.literal("").transform(() => undefined)),
    latitude: semNaN(
      z
        .number({ error: msgTipo("Informe um número") })
        .min(-90, "Latitude mínima -90")
        .max(90, "Latitude máxima 90")
        .optional()
    ),
    longitude: semNaN(
      z
        .number({ error: msgTipo("Informe um número") })
        .min(-180, "Longitude mínima -180")
        .max(180, "Longitude máxima 180")
        .optional()
    ),
    observacao: optionalString(2000, "Máximo 2000 caracteres"),
    // T-106 — qualidade do RAP. Percentuais 0-100 (CHECK espelhado na 0069).
    teor_cap_residual_percent: percentualOpcional(
      "Teor de CAP residual deve ficar entre 0 e 100%"
    ),
    umidade_percent: percentualOpcional("Umidade deve ficar entre 0 e 100%"),
    finos_percent: percentualOpcional("Finos devem ficar entre 0 e 100%"),
    contaminacao: z
      .enum(OPCOES_CONTAMINACAO)
      .optional()
      .or(z.literal("").transform(() => undefined)),
  })
  .refine(
    (v) =>
      (v.latitude === undefined && v.longitude === undefined) ||
      (typeof v.latitude === "number" && typeof v.longitude === "number"),
    {
      message:
        "Latitude e longitude devem ser informados juntos (ambos ou nenhum).",
      path: ["latitude"],
    }
  );

export type PilhaFormValues = z.infer<typeof PILHA_FORM_SCHEMA>;

/** Opções para selects do form. */
export const PILHA_SENTIDO_OPTIONS: {
  value: NonNullable<PilhaFormValues["sentido"]>;
  label: string;
}[] = [
  { value: "crescente", label: "Crescente" },
  { value: "decrescente", label: "Decrescente" },
  { value: "ambos", label: "Ambos" },
];

export const PILHA_CERCA_TELA_OPTIONS: {
  value: NonNullable<PilhaFormValues["cerca_tela"]>;
  label: string;
}[] = [
  { value: "sem_protecao", label: "Sem proteção" },
  { value: "telada", label: "Telada" },
  { value: "cercada", label: "Cercada" },
];

export const PILHA_TIPO_ESTOQUE_OPTIONS: {
  value: NonNullable<PilhaFormValues["tipo_estoque"]>;
  label: string;
}[] = [
  { value: "definitivo", label: "Definitivo" },
  { value: "temporario", label: "Temporário" },
];

/**
 * Status de exibição da pilha — DERIVADO, não persistido.
 *
 * Heurística (implementada em `queries.ts:deriveStatus`):
 *   - "atencao" se a contaminação do último levantamento (ou, sem levantamento, a do cadastro) ∈ {"organica", "inorganica"}.
 *   - "disponivel" caso contrário (inclui pilha sem contaminação informada).
 */
export type PilhaStatus = "disponivel" | "atencao";

/** Mapa PilhaStatus → StatusBadgeStatus (paleta canônica do Design System). */
export const PILHA_STATUS_TO_BADGE: Record<PilhaStatus, StatusBadgeStatus> = {
  disponivel: "valido", // tom success — StatusBadge resolve a cor pelo token
  atencao: "atencao", // tom attention — StatusBadge resolve a cor pelo token
};

export const PILHA_STATUS_LABEL: Record<PilhaStatus, string> = {
  disponivel: "Disponível",
  atencao: "Atenção",
};

/**
 * Registro de pilha retornada pela listagem (T-19).
 *
 * Campos:
 *  - `volume_m3` e `massa_t` vêm do último `levantamento_rap` (join client-side).
 *  - `massa_t` vem pronta de `vw_pilha_ultimo_levantamento`.
 *  - `contaminacao` é o valor string do último levantamento (pt-BR bruto).
 *  - `status` é derivado conforme regra acima.
 */
export interface PilhaSummary {
  id: string;
  nome: string;
  status: PilhaStatus;
  usina_id: string | null;
  usina_nome: string | null;
  rodovia: string | null;
  km: string | null;
  municipio: string | null;
  volume_m3: number | null;
  massa_t: number | null;
  /** Do último levantamento; sem levantamento, a do cadastro. */
  contaminacao: string | null;
  latitude: number | null;
  longitude: number | null;
  atualizado_em: string;
}

/** De onde saiu a densidade da massa da pilha: do levantamento, da obra ou da literatura. */
export type OrigemDensidadePilha = "levantamento" | "campo" | "literatura";

export const ORIGEM_DENSIDADE_PILHA_LABEL: Record<OrigemDensidadePilha, string> = {
  levantamento: "medida no levantamento",
  campo: "medida na obra",
  literatura: "média da literatura",
};

/** Campos de qualidade do RAP medidos no cadastro da pilha (T-106). */
export interface QualidadeRap {
  teor_cap_residual_percent: number | null;
  umidade_percent: number | null;
  finos_percent: number | null;
}

/**
 * Detalhe completo da pilha (T-20).
 *
 * Estende PilhaSummary com campos extras do cadastro (sentido, cerca,
 * tipo_estoque, observação) + auditoria (criado_em, criado_por). Inclui
 * também `densidade` do último levantamento — necessária para o CalcPopover
 * da massa em `PilhaDetalhe.tsx` (Massa = Volume × Densidade).
 */
export interface PilhaDetail extends PilhaSummary, QualidadeRap, Cancelamento {
  /** Densidade (t/m³) usada na massa — null quando sem levantamento. */
  densidade: number | null;
  densidade_origem: OrigemDensidadePilha | null;
  criado_por: string | null;
  sentido: string | null;
  cerca_tela: string | null;
  tipo_estoque: string | null;
  observacao: string | null;
  criado_em: string;
  criado_por_nome: string | null;
}

/**
 * Linha de histórico de levantamento (T-20 timeline).
 *
 * Vem de `levantamento_rap` ordenado por `data DESC`. `criado_por_nome` é
 * resolvido em batch pela query (join com `app_user.nome`).
 */
export interface LevantamentoHistorico {
  id: string;
  /** ISO date (yyyy-mm-dd). */
  data: string;
  volume_m3: number;
  densidade: number | null;
  contaminacao: string | null;
  observacao: string | null;
  criado_em: string;
  /** Resolvido via join batch com app_user.nome; null quando sem criador. */
  criado_por_nome: string | null;
}

/**
 * Lote que reutilizou a pilha (T-20 lista de lotes).
 *
 * Vem de `lote_usinagem WHERE pilha_id = $1`. Subset do schema completo do
 * lote — apenas campos necessários para exibição na lista de reuso do detalhe.
 */
export interface LoteReutilizouRap {
  id: string;
  ticket: string;
  /** Status DB canônico do lote (rascunho|valido|bloqueado|liberado). */
  status: StatusBadgeStatus;
  /** ISO date (yyyy-mm-dd). */
  data_usinagem: string;
  quantidade_usinada_t: number | null;
}

/**
 * Rótulos pt-BR do domínio de contaminação (`estoque_pilha.contaminacao`,
 * CHECK na 0069). Categórico por natureza — não é medida numérica.
 */
export const CONTAMINACAO_LABEL: Record<string, string> = {
  organica: "Contaminação orgânica",
  inorganica: "Contaminação inorgânica",
  limpo: "Material limpo",
};

/** Opções do select de contaminação no form de cadastro (T-106). */
export const PILHA_CONTAMINACAO_OPTIONS: {
  value: Contaminacao;
  label: string;
}[] = OPCOES_CONTAMINACAO.map((value) => ({
  value,
  label: CONTAMINACAO_LABEL[value],
}));

/**
 * Pilha contaminada = qualquer valor de contaminação que não seja "limpo".
 *
 * Pilha sem contaminação informada NÃO conta como contaminada (é ausência de
 * medição, não ausência de contaminação) — por isso o KPI reporta o total
 * medido junto com a taxa, senão a taxa mente sobre a cobertura.
 */
export function isPilhaContaminada(contaminacao: string | null): boolean {
  return contaminacao === "organica" || contaminacao === "inorganica";
}

/** KPI T-106: taxa de contaminação das pilhas da obra. */
export interface TaxaContaminacao {
  /** Pilhas com contaminação informada (denominador da taxa). */
  medidas: number;
  /** Pilhas com contaminação orgânica ou inorgânica. */
  contaminadas: number;
  /** Percentual 0-100 sobre as medidas; null quando nenhuma foi medida. */
  percentual: number | null;
}

export function calcularTaxaContaminacao(
  pilhas: { contaminacao: string | null }[]
): TaxaContaminacao {
  const medidas = pilhas.filter((p) => p.contaminacao !== null).length;
  const contaminadas = pilhas.filter((p) => isPilhaContaminada(p.contaminacao)).length;
  return {
    medidas,
    contaminadas,
    percentual: medidas === 0 ? null : Number(((contaminadas / medidas) * 100).toFixed(1)),
  };
}

/** Texto do TipBasic para o card de Contaminação (T-20). */
export const CONTAMINACAO_TIP =
  "Tipo de material estranho (solo, agregado não asfáltico) presente na " +
  "pilha de fresado. Identificado no último levantamento de estoque.";

/**
 * Payload enviado ao RPC `create_pilha(...)`.
 *
 * Campos casam com os Args do RPC em `supabase/migrations/0014_pilha_create_rpc.sql`.
 * O RPC computa `geom` a partir de (latitude, longitude) internamente.
 */
/** Opção para o `<select>` "Pátio de destino" no form de fresagem (T-97: substitui `PatioFresadoOption`). */
export interface PilhaOption {
  id: string;
  nome: string;
}

export interface CreatePilhaRpcArgs {
  p_nome: string;
  p_obra_id: string;
  p_rodovia?: string | null;
  p_km?: string | null;
  p_municipio?: string | null;
  p_sentido?: string | null;
  p_cerca_tela?: string | null;
  p_tipo_estoque?: string | null;
  p_latitude?: number | null;
  p_longitude?: number | null;
  p_observacao?: string | null;
  p_usina_id?: string | null;
  p_capturado_lat?: number | null;
  p_capturado_lng?: number | null;
  /** T-106 — qualidade do RAP (colunas novas da 0069). */
  p_teor_cap_residual_percent?: number | null;
  p_umidade_percent?: number | null;
  p_finos_percent?: number | null;
  p_contaminacao?: string | null;
}
