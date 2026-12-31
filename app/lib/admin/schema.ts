import { COR_HEX } from "@/lib/theme/acento";
import { z, msgTipo } from "@/lib/zod";
import { lerKm } from "@/lib/domain/malha/numeros";
import { TRECHO_BASE_FIELDS } from "@/lib/trecho/schema";
import { ladoPistaNovaSchema, type LadoPistaNova } from "./trecho/schema";

/**
 * T-88 (T-76) — contratos da área administrativa.
 *
 * Dois níveis de administração convivem em `/admin`, e a diferença importa:
 *
 *   - ADMIN DO TENANT (`app_user.is_tenant_admin`) — administra o PRÓPRIO
 *     cliente: usuários, projetos, memberships, acento visual, auditoria.
 *   - SUPERADMIN DE PLATAFORMA (`platform_admin`, T-75) — tudo isso em
 *     QUALQUER cliente, via impersonação de tenant. A lista de concessões e
 *     o botão "assumir" só existem para ele.
 *
 * A fronteira de segurança real é a RLS (`current_tenant_id()` v3), não estes
 * tipos — eles só descrevem o que a UI pode desenhar.
 */

/** Papéis de `public.user_role` (enum criado na migration 0000). */
export const USER_ROLES = [
  "owner",
  "admin",
  "gestor",
  "operador",
  "leitor",
  // T-250 (migration 0126): papéis da usina.
  "fiscal_usina",
  "apontador",
  // Migration 0226: laboratório (recebe remessa de testemunho e preenche ficha; não valida).
  "laboratorio",
] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** O papel Laboratório. O banco o reconhece por este mesmo texto (`role::text = 'laboratorio'`, migration 0226). */
export const PAPEL_LABORATORIO = "laboratorio" as const satisfies UserRole;

export const ROLE_LABEL: Record<UserRole, string> = {
  owner: "Proprietário",
  admin: "Administrador",
  gestor: "Gestor",
  operador: "Operador",
  leitor: "Visualizador",
  fiscal_usina: "Fiscal da usina",
  apontador: "Apontador",
  laboratorio: "Laboratório",
};

/**
 * "Ver relatórios" da matriz (fichas de ensaio, indicadores de qualidade e quadro de NC): papéis que
 * veem na obra. O admin do cliente vê sempre. Paridade com `pode_ver_relatorios_obra_ids()` (migration
 * 0176) em `lib/__tests__/ver_relatorios_paridade_sql.test.ts`. A decisão por obra é `podeVerRelatorios`
 * (lib/auth.ts); o menu e a matriz usam `papelVeRelatorios`.
 */
export const PAPEIS_VER_RELATORIOS = ["owner", "admin", "gestor", "operador", "leitor"] as const satisfies readonly UserRole[];

/**
 * "Registrar aplicação" (botão em /campo e action): papéis que registram na obra, além do admin do cliente.
 * Paridade com `pode_registrar_aplicacao_obra_ids()` (migration 0187) em `lib/__tests__/registrar_aplicacao_paridade_sql.test.ts`.
 * Desde a 0204 esses papéis enviam o cadastro para o gestor decidir; cadastrar direto é de `podeGerirAplicacao` (lib/auth.ts). Só INSERT: editar e apagar seguem de quem escreve na obra.
 */
export const PAPEIS_REGISTRAR_APLICACAO = ["owner", "admin", "gestor", "operador", "apontador", "fiscal_usina"] as const satisfies readonly UserRole[];

export function papelVeRelatorios(papel: string | null | undefined): boolean {
  return PAPEIS_VER_RELATORIOS.some((p) => p === papel);
}

/**
 * Laboratório (migration 0226). "Preencher ficha" e "Receber remessa": quem escreve na obra (`pode_escrever_obra`:
 * owner, admin, gestor, operador) mais o laboratório. Paridade em `lib/__tests__/auth_laboratorio.test.ts`. A decisão
 * por obra é `podePreencherFicha` / `podeReceberRemessa` (lib/auth.ts).
 */
export const PAPEIS_PREENCHER_FICHA = ["owner", "admin", "gestor", "operador", PAPEL_LABORATORIO] as const satisfies readonly UserRole[];
export const PAPEIS_RECEBER_REMESSA = ["owner", "admin", "gestor", "operador", PAPEL_LABORATORIO] as const satisfies readonly UserRole[];

/** "Ver fichas de ensaio": quem vê relatórios mais o laboratório (`pode_ver_fichas`, 0226). Indicadores e NC seguem só de `PAPEIS_VER_RELATORIOS`. */
export const PAPEIS_VER_FICHAS = [...PAPEIS_VER_RELATORIOS, PAPEL_LABORATORIO] as const satisfies readonly UserRole[];

/**
 * PDF da ficha ANTES da validação (marca "NÃO VALIDADO", 0228): quem preenche E vê a ficha. A planilha só sai depois de validar.
 * Decisão por obra: `exportacoesDaFicha` (lib/auth.ts); no banco, `registrar_emissao_ficha`.
 */
export const PAPEIS_EMITIR_FICHA_NAO_VALIDADA = PAPEIS_PREENCHER_FICHA.filter((p) =>
  (PAPEIS_VER_FICHAS as readonly string[]).includes(p)
) as readonly UserRole[];

/** Ficha REPROVADA: o PDF com a marca sai para todo papel que vê as fichas (leitor incluído). Fiscal da usina e apontador não. */
export const PAPEIS_EMITIR_FICHA_REPROVADA = PAPEIS_VER_FICHAS;

export function papelVeFichas(papel: string | null | undefined): boolean {
  return PAPEIS_VER_FICHAS.some((p) => p === papel);
}

/**
 * Validar ficha (validar, reprovar, mandar repetir, reabrir): gestor da obra e admin/owner da concessão
 * (`user_is_gestor_for_obra`); além do administrador do cliente. O laboratório NÃO valida. Mesma regra de `ehValidadorFicha`.
 */
export const PAPEIS_VALIDAR_FICHA = ["owner", "admin", "gestor"] as const satisfies readonly UserRole[];

/** Quem pode ser marcado laboratorista responsável e assinar o laudo (0259): gestor e administrador ficam fora. */
export const PAPEIS_ASSINAR_LAUDO = ["operador", PAPEL_LABORATORIO] as const satisfies readonly UserRole[];

// ---------------------------------------------------------------------------
// Contexto de acesso
// ---------------------------------------------------------------------------

export interface AdminContext {
  userId: string;
  email: string | null;
  /** Tenant efetivo — o impersonado, quando há impersonação ativa. */
  tenantId: string | null;
  tenantNome: string | null;
  tenantSlug: string | null;
  tenantLogoUrl: string | null;
  tenantLogoBrancaUrl: string | null;
  tenantCor: string | null;
  isTenantAdmin: boolean;
  isPlatformAdmin: boolean;
  /** Tenant "de casa" do superadmin, quando ele está impersonando outro. */
  impersonandoDe: { id: string; nome: string } | null;
}

// ---------------------------------------------------------------------------
// Tenants (concessões) — só superadmin
// ---------------------------------------------------------------------------

export interface TenantRow {
  id: string;
  nome: string;
  slug: string;
  cnpj: string | null;
  status: "ativo" | "suspenso" | "cancelado";
  /** Quantas versões históricas ficam disponíveis para restauro (default 2). */
  max_versoes_restauraveis: number;
  /** URL pública do logo (bucket tenant-logos) — null = sem logo. */
  logo_url: string | null;
  /** Versão branca, para a barra escura (0236) — null = usa a padrão em negativo. */
  logo_branca_url: string | null;
  /** #RRGGBB dos botões, links e menu (DECISÃO-390); o contraste é ajustado em `lib/theme/acento.ts`. */
  cor_acento: string;
  endereco: string | null;
  municipio: string | null;
  uf: string | null;
  cep: string | null;
  /** T-227 C5 — política de qualidade do cliente (opcional). */
  politica_qualidade_nome: string | null;
  politica_qualidade_codigo: string | null;
  criado_em: string;
  /** Agregados para a listagem — evitam N+1 no render. */
  usuarios: number;
  projetos: number;
}

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .optional()
    .nullable();

export const tenantFormSchema = z.object({
  nome: z.string().trim().min(2, "Nome obrigatório (mín. 2 caracteres)"),
  slug: z
    .string()
    .trim()
    .min(2, "Slug obrigatório")
    .regex(
      /^[a-z0-9-]+$/,
      "Slug aceita só minúsculas, números e hífen (vai para URL)"
    ),
  cnpj: z
    .string()
    .trim()
    .regex(/^\d{14}$/, "CNPJ deve ter 14 dígitos")
    .or(z.literal(""))
    .transform((v) => (v === "" ? null : v))
    .nullable(),
  status: z.enum(["ativo", "suspenso", "cancelado"]),
  max_versoes_restauraveis: z
    .number({ error: msgTipo("Informe um número") })
    .int("Deve ser um número inteiro")
    .min(1, "Mínimo 1 versão")
    .max(20, "Máximo 20 versões"),
  endereco: optionalTrimmed(200),
  municipio: optionalTrimmed(100),
  uf: optionalTrimmed(2),
  cep: optionalTrimmed(9),
  politica_qualidade_nome: optionalTrimmed(200),
  politica_qualidade_codigo: optionalTrimmed(60),
  /** Ausente = não muda. */
  cor_acento: z.string().regex(COR_HEX, "Cor deve ser #RRGGBB").optional(),
  /**
   * 0230: prazo, em dias corridos, da NC aberta por ficha reprovada. Ausente = não muda (e a coluna nem entra no
   * update). O banco repete a faixa (CHECK 1 a 90); não há norma por trás do número.
   */
  prazo_nc_automatica_dias: z
    .number({ error: msgTipo("Informe um número") })
    .int("Deve ser um número inteiro")
    .min(1, "Mínimo 1 dia")
    .max(90, "Máximo 90 dias")
    .optional(),
  /** 0242: prazo, em dias corridos, para responder contestação de NC. Mesma faixa e mesma regra de ausência. */
  prazo_resposta_contestacao_dias: z
    .number({ error: msgTipo("Informe um número") })
    .int("Deve ser um número inteiro")
    .min(1, "Mínimo 1 dia")
    .max(90, "Máximo 90 dias")
    .optional(),
});

/** Nova concessão (Task usuário 2026-08-22 #5) — só platform_admin cria. */
export const criarTenantSchema = z.object({
  nome: z.string().trim().min(2, "Nome obrigatório (mín. 2 caracteres)"),
  slug: z
    .string()
    .trim()
    .min(2, "Slug obrigatório")
    .regex(/^[a-z0-9-]+$/, "Slug aceita só minúsculas, números e hífen"),
  cnpj: z
    .string()
    .trim()
    .regex(/^\d{14}$/, "CNPJ deve ter 14 dígitos")
    .or(z.literal(""))
    .transform((v) => (v === "" ? null : v))
    .nullable(),
  politica_qualidade_nome: optionalTrimmed(200),
  politica_qualidade_codigo: optionalTrimmed(60),
});
/** Cliente novo pela tela: os dados da empresa mais quem administra só ela (recebe o convite). */
export const criarClienteSchema = criarTenantSchema.extend({
  admin_nome: z.string().trim().min(2, "Nome obrigatório (mín. 2 caracteres)"),
  admin_email: z.string().trim().email("E-mail inválido"),
});
export type CriarTenantValues = z.infer<typeof criarTenantSchema>;
export type TenantFormValues = z.infer<typeof tenantFormSchema>;

// ---------------------------------------------------------------------------
// Projetos (concessões dentro do tenant)
// ---------------------------------------------------------------------------

export interface ProjetoRow {
  id: string;
  nome: string;
  codigo: string | null;
  status: "ativo" | "encerrado";
  rodovias: string[];
  criado_em: string;
  membros: number;
  obras: number;
  /** T-210 — logo da concessão (bucket tenant-logos); null = nome em texto. */
  logo_url: string | null;
}

// ---------------------------------------------------------------------------
// Obras (Task usuário 2026-08-22 #2/#5) — não existia NENHUMA tela de CRUD
// antes desta fatia; `obra` (migration 0011) só era populada por seed manual.
// ---------------------------------------------------------------------------

export const OBRA_STATUS = ["ativo", "pausado", "encerrado"] as const;
export type ObraStatus = (typeof OBRA_STATUS)[number];

export const OBRA_STATUS_LABEL: Record<ObraStatus, string> = {
  ativo: "Ativo",
  pausado: "Pausado",
  encerrado: "Encerrado",
};

export interface ObraRow {
  id: string;
  nome: string;
  codigo: string | null;
  status: ObraStatus;
  projeto_id: string;
  projeto_nome: string;
  criado_em: string;
  latitude: number | null;
  longitude: number | null;
  /** T-166 — Lote ao qual a obra pertence (opcional). */
  lote_concessao_id: string | null;
  lote_codigo: string | null;
  /** T-208 — nome gerado pela malha (renomeado pelo sistema); editar o nome desliga. */
  nome_automatico: boolean;
  /** T-210 — parte digitada do nome (sem o prefixo Zona · TH); null = nome automático. */
  nome_base?: string | null;
  /** T-281 — chave do tipo no catálogo fixo (o campo "Lado da pista nova" só vale para `duplicacao`). */
  tipo_catalogo?: string | null;
  /** T-281 (DECISÃO-129) — lado da pista nova de uma duplicação; nulo = não informado. */
  lado_pista_nova?: LadoPistaNova | null;
  /** Mig 0198 — contrato da obra (texto curto); nulo = não cadastrado. */
  contrato?: string | null;
  /** Mig 0239 — tipo detalhado (texto curto); entra no nome automático no lugar do tipo. */
  tipo_detalhe?: string | null;
  /** T-208 — só preenchido por `getObraById` (embed das faixas); o formulário decide o botão com isso. */
  tem_faixa?: boolean;
}

/** T-166 — opção do seletor de Lote; `projeto_id` permite filtrar pela concessão escolhida. */
export interface LoteOpcao {
  id: string;
  projeto_id: string;
  codigo: string;
  descricao: string;
}

/**
 * Latitude/longitude: ambos-ou-nenhum (Mapas F6 — marker da obra na camada
 * de NC). `.optional()` além de `.nullable()` — callers anteriores a esta
 * fatia (ex.: `criarObraAction`, testes existentes) não enviam essas
 * chaves; ausência é tratada igual a `null` (obra sem coordenada, comum).
 */
const obraGeoSchema = z
  .object({
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
  })
  .transform((v) => ({
    latitude: v.latitude ?? null,
    longitude: v.longitude ?? null,
  }))
  .refine((v) => (v.latitude === null) === (v.longitude === null), {
    message: "Latitude e longitude devem ser informadas juntas (ambas ou nenhuma).",
    path: ["latitude"],
  });

/**
 * Contrato da obra (mig 0198): texto curto e opcional, até 120 caracteres (mesmo limite do CHECK do banco).
 * Ausente = não mexe no que está gravado; "" ou null = sem contrato (grava nulo).
 */
const contratoObraSchema = z
  .string()
  .trim()
  .max(120, "Contrato com no máximo 120 caracteres")
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

/** Tipo detalhado da obra (mig 0239): mesma regra do contrato. */
const tipoDetalheObraSchema = z
  .string()
  .trim()
  .max(120, "Tipo detalhado com no máximo 120 caracteres")
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .optional();

export const obraFormSchema = z
  .object({
    tipo_detalhe: tipoDetalheObraSchema,
    nome: z.string().trim().min(2, "Nome obrigatório (mín. 2 caracteres)"),
    contrato: contratoObraSchema,
    codigo: z
      .string()
      .trim()
      .max(40, "Código muito longo")
      .or(z.literal(""))
      .transform((v) => (v === "" ? null : v))
      .nullable(),
    projeto_id: z.string().guid("Selecione uma concessão"),
    status: z.enum(OBRA_STATUS),
    // T-166: vínculo opcional com o Lote. "" (opção "Sem lote" do select) e
    // ausência viram null. Que o lote seja DA MESMA concessão é checado na
    // action e garantido no banco pela FK composta da mig 0081.
    lote_concessao_id: z
      .string()
      .guid("Lote inválido")
      .or(z.literal(""))
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
    // T-281 (DECISÃO-129): lado da pista nova da duplicação. Ausente = não mexe
    // no que está gravado; "" = "Não informado" (grava nulo).
    lado_pista_nova: ladoPistaNovaSchema.optional(),
  })
  .and(obraGeoSchema);
export type ObraFormValues = z.infer<typeof obraFormSchema>;

// ---------------------------------------------------------------------------
// Contexto da obra (funil Control, 2026-08-24): trechos + catálogo de etapas.
// Cadastro restrito a Admin Cliente/Master, mesma tela `/admin/obras/[id]`.
// Tipos/schema de trecho vivem em `lib/trecho/` (domínio canônico); só o
// formulário de etapa (entidade nova, sem outro consumidor) mora aqui.
// ---------------------------------------------------------------------------

export interface EtapaObraRow {
  id: string;
  nome: string;
  ordem: number;
  ativo: boolean;
  criado_em: string;
}

export const etapaObraFormSchema = z.object({
  nome: z.string().trim().min(2, "Nome obrigatório (mín. 2 caracteres)").max(120, "Máximo 120 caracteres"),
  ordem: z
    .number({ error: msgTipo("Ordem deve ser numérica") })
    .int("Deve ser um número inteiro")
    .min(0, "Ordem deve ser ≥ 0"),
});
export type EtapaObraFormValues = z.infer<typeof etapaObraFormSchema>;

export const projetoFormSchema = z.object({
  // Q-08: espaços internos seguidos viram um (o índice único do banco só compara `lower(btrim(nome))`).
  nome: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, " "))
    .pipe(
      z
        .string()
        .min(2, "Nome obrigatório (mín. 2 caracteres)")
        .max(120, "Nome deve ter no máximo 120 caracteres.")
    ),
  codigo: z
    .string()
    .trim()
    .max(40, "Código muito longo")
    .or(z.literal(""))
    .transform((v) => (v === "" ? null : v))
    .nullable(),
  status: z.enum(["ativo", "encerrado"]),
});
export type ProjetoFormValues = z.infer<typeof projetoFormSchema>;

// ---------------------------------------------------------------------------
// Lote de concessão (T-166) — nível entre Concessão (projeto) e Obra. Tabela
// `lote_concessao` (nome desambiguado porque `lote_usinagem` já ocupa o
// termo); a UI mostra "Lote".
// ---------------------------------------------------------------------------

export interface LoteConcessaoRow {
  id: string;
  projeto_id: string;
  projeto_nome: string;
  codigo: string;
  descricao: string;
  obras: number;
  criado_em: string;
}

export const loteConcessaoFormSchema = z.object({
  projeto_id: z.string().guid("Selecione uma concessão"),
  // Maiúsculas: o UNIQUE (tenant, projeto, codigo) do banco diferencia caixa,
  // então "l001" e "L001" conviveriam como lotes distintos na mesma concessão.
  codigo: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{4}$/, "Código deve ter exatamente 4 letras ou números")
    .transform((v) => v.toUpperCase()),
  descricao: z
    .string()
    .trim()
    .min(1, "Descrição obrigatória")
    .max(200, "Máximo 200 caracteres"),
});
export type LoteConcessaoFormValues = z.infer<typeof loteConcessaoFormSchema>;

/**
 * Faixa de malha de um lote (T-169 f5, `lote_faixa`). O km aceita estaca
 * ("120+000") ou número ("120,5"), com o mesmo leitor do KMZ.
 * Intervalo semiaberto [início, fim) — o mesmo do EXCLUDE da mig 0082.
 */
const kmDeFormulario = (rotulo: string) =>
  z.preprocess(
    (v) => (typeof v === "string" ? lerKm(v) ?? v : v),
    z.number({ error: msgTipo(`${rotulo} ilegível — use 120+000 ou 120,5`) }).min(0).max(99_999.999)
  );

export const faixaLoteFormSchema = z
  .object({
    lote_concessao_id: z.string().guid("Lote inválido"),
    rodovia: z.string().trim().min(1, "Selecione a rodovia"),
    km_inicial: kmDeFormulario("Km inicial"),
    km_final: kmDeFormulario("Km final"),
  })
  .refine((f) => f.km_final > f.km_inicial, {
    path: ["km_final"],
    message: "Km final deve ser maior que o inicial",
  });
export type FaixaLoteFormValues = z.infer<typeof faixaLoteFormSchema>;

/**
 * Faixa de uma OBRA (T-169 f6, `obra_faixa`). Diferente da faixa de lote,
 * sobreposição é permitida (uma obra pode invadir outra — vira aviso, não
 * erro) e intervalo PONTUAL é válido: obra do tipo ponto (praça, OAE…) grava
 * km_final = km_inicial (§6.1).
 */
export const faixaObraFormSchema = z
  .object({
    obra_id: z.string().guid("Obra inválida"),
    rodovia: z.string().trim().min(1, "Selecione a rodovia"),
    km_inicial: kmDeFormulario("Km inicial"),
    km_final: kmDeFormulario("Km final"),
    // Sentido é texto livre no KMZ PER ("Sentido/Tipo"); opcional.
    sentido: z
      .string()
      .trim()
      .max(120, "Máximo 120 caracteres")
      .or(z.literal(""))
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .refine((f) => f.km_final >= f.km_inicial, {
    path: ["km_final"],
    message: "Km final deve ser maior ou igual ao inicial (ponto: iguais)",
  });
export type FaixaObraFormValues = z.infer<typeof faixaObraFormSchema>;

const CHAVE_TIPO_OBRA = /^[a-z0-9_]{2,40}$/; // mesmo padrão de tipos_obra.ts / tipo_obra_cliente.codigo

/**
 * Obra criada pelo wizard de implantação (T-169 f6, etapa Obras): tipo de
 * obra (catálogo fixo OU tipo do cliente, XOR — CHECK da mig 0082), ano de
 * concessão e a 1ª faixa OBRIGATÓRIA — toda obra manual nasce com pelo menos
 * uma fatia; faixas extras entram pela tela (FaixasDaObra).
 */
export const obraWizardFormSchema = z
  .object({
    nome: z.string().trim().min(2, "Nome obrigatório (mín. 2 caracteres)").max(200),
    contrato: contratoObraSchema,
    codigo: z
      .string()
      .trim()
      .max(40, "Código muito longo")
      .or(z.literal(""))
      .transform((v) => (v === "" ? null : v))
      .nullable(),
    projeto_id: z.string().guid("Selecione uma concessão"),
    status: z.enum(OBRA_STATUS),
    lote_concessao_id: z
      .string()
      .guid("Lote inválido")
      .or(z.literal(""))
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
    tipo_catalogo: z
      .string()
      .regex(CHAVE_TIPO_OBRA, "Tipo inválido")
      .or(z.literal(""))
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
    tipo_cliente_id: z
      .string()
      .guid("Tipo inválido")
      .or(z.literal(""))
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
    ano_concessao: z.preprocess(
      (v) => (v === "" || v === null || v === undefined ? null : typeof v === "string" ? Number(v) : v),
      z
        .number({ error: msgTipo("Ano ilegível") })
        .int("Ano deve ser inteiro")
        .min(1, "Ano entre 1 e 50")
        .max(50, "Ano entre 1 e 50")
        .nullable()
    ),
    faixa_rodovia: z.string().trim().min(1, "Selecione a rodovia"),
    faixa_km_inicial: kmDeFormulario("Km inicial"),
    faixa_km_final: kmDeFormulario("Km final"),
    faixa_sentido: z
      .string()
      .trim()
      .max(120, "Máximo 120 caracteres")
      .or(z.literal(""))
      .nullable()
      .optional()
      .transform((v) => (v ? v : null)),
  })
  .refine((o) => o.faixa_km_final >= o.faixa_km_inicial, {
    path: ["faixa_km_final"],
    message: "Km final deve ser maior ou igual ao inicial (ponto: iguais)",
  })
  .refine((o) => (o.tipo_catalogo !== null) !== (o.tipo_cliente_id !== null), {
    path: ["tipo_catalogo"],
    message: "Escolha UM tipo — do catálogo ou do cliente",
  });
export type ObraWizardFormValues = z.infer<typeof obraWizardFormSchema>;

/**
 * Tipo de obra próprio do cliente (`tipo_obra_cliente`, mig 0082). Código
 * lowercase_snake, NÃO pode colidir com chave do catálogo fixo (o catálogo é
 * TS — a checagem é aqui na action, o banco não o conhece).
 */
export const tipoObraClienteFormSchema = z.object({
  codigo: z
    .string()
    .trim()
    .regex(CHAVE_TIPO_OBRA, "Código deve ser lowercase_snake (2–40: a-z, 0-9, _)")
    .toLowerCase(),
  nome: z.string().trim().min(2, "Nome obrigatório (mín. 2 caracteres)").max(120, "Máximo 120 caracteres"),
  familia: z.enum(["ampliacao_capacidade", "melhorias", "restauracao", "operacional"], {
    error: "Selecione a família",
  }),
});
export type TipoObraClienteFormValues = z.infer<typeof tipoObraClienteFormSchema>;

/**
 * Segmento criado pelo wizard (T-169 f7, etapa Segmentos) — grava `trecho`
 * (rótulo "Segmento" desde a T-166) COM geometria derivada da malha via
 * `malha_linha`/`malha_ponto` (§5): o usuário digita rodovia+km, nunca
 * coordenada. Linear apenas — trecho pontual segue no funil da obra.
 * sentido/pista/faixa vêm de `TRECHO_BASE_FIELDS`: o CHECK
 * `trecho_linear_completo` (mig 0046) exige os 3 enums em trecho linear.
 */
export const segmentoWizardFormSchema = z
  .object({
    obra_id: z.string().guid("Obra inválida"),
    rodovia: z.string().trim().min(1, "Selecione a rodovia"),
    km_inicial: kmDeFormulario("Km inicial"),
    km_final: kmDeFormulario("Km final"),
    ...TRECHO_BASE_FIELDS.pick({ sentido: true, pista: true, faixa: true }).shape,
  })
  .refine((f) => f.km_final >= f.km_inicial, {
    path: ["km_final"],
    message: "Km final deve ser maior ou igual ao inicial",
  });
export type SegmentoWizardFormValues = z.infer<typeof segmentoWizardFormSchema>;

// ---------------------------------------------------------------------------
// Usuários
// ---------------------------------------------------------------------------

export interface UsuarioMembership {
  projeto_id: string;
  projeto_nome: string;
  role: UserRole;
  /** Só no papel Laboratório (0245): decide quais envios de testemunho a pessoa vê. Nulo = nenhum. */
  laboratorio_id: string | null;
}

export interface UsuarioRow {
  id: string;
  nome: string | null;
  email: string | null;
  is_tenant_admin: boolean;
  criado_em: string;
  /** Vem do GoTrue (`banned_until`), não de coluna em `app_user`. */
  bloqueado: boolean;
  /** null enquanto o convite está pendente — o createUser do GoTrue preenche last_sign_in_at sem login real. */
  ultimo_acesso: string | null;
  /** GoTrue `email_confirmed_at` nulo: o link do convite ainda não foi usado (T-168). */
  convite_pendente: boolean;
  /** Quando o último link foi gerado (`invited_at`, senão `confirmation_sent_at`); a UI só o mostra se pendente. */
  convite_enviado_em: string | null;
  memberships: UsuarioMembership[];
}

export const usuarioFormSchema = z.object({
  nome: z.string().trim().min(2, "Nome obrigatório (mín. 2 caracteres)"),
  is_tenant_admin: z.boolean(),
});
export type UsuarioFormValues = z.infer<typeof usuarioFormSchema>;

export const membershipSchema = z.object({
  projeto_id: z.string().guid("Projeto inválido"),
  role: z.enum(USER_ROLES),
});
export type MembershipValues = z.infer<typeof membershipSchema>;

/** Laboratório da pessoa na concessão (0245); nulo desliga. */
export const laboratorioDoUsuarioSchema = z.object({
  projeto_id: z.string().guid("Projeto inválido"),
  laboratorio_id: z.string().guid("Laboratório inválido").nullable(),
});

/**
 * Convite de novo usuário (T-79). Projeto+papel são obrigatórios aqui —
 * diferente de `membershipSchema` (adicionar acesso a um usuário que já
 * existe), um usuário recém-criado sem NENHUM projeto não consegue fazer
 * nada no sistema, então o convite já nasce com o primeiro acesso definido.
 */
export const convidarUsuarioSchema = z.object({
  email: z.string().trim().email("E-mail inválido"),
  nome: z.string().trim().min(2, "Nome obrigatório (mín. 2 caracteres)"),
  projeto_id: z.string().guid("Selecione um projeto"),
  role: z.enum(USER_ROLES),
});
export type ConvidarUsuarioValues = z.infer<typeof convidarUsuarioSchema>;

// ---------------------------------------------------------------------------
// Auditoria
// ---------------------------------------------------------------------------

/** `EVENTO` = evento de acesso gravado por `registrar_evento_acesso` (0181), sem diff antes/depois. */
export type AuditoriaAcao = "INSERT" | "UPDATE" | "DELETE" | "EVENTO";

/**
 * Tipos de evento de acesso gravados por `registrar_evento_acesso_app` (0193; antes `registrar_evento_acesso`, 0181/0186) —
 * a MESMA lista da função (teste de paridade em `lib/__tests__/evento_acesso_sql.test.ts`). Só o aplicativo grava. Os quatro
 * primeiros têm o efeito no serviço de login e são registrados ANTES do efeito; os quatro "não concluído" são gravados quando
 * o efeito falha DEPOIS do registro. Evento novo: tipo na função SQL, aqui e o rótulo abaixo.
 */
export const EVENTOS_ACESSO = [
  "link_senha_gerado",
  "usuario_bloqueado",
  "usuario_desbloqueado",
  "convite_revogado",
  "link_senha_nao_gerado",
  "bloqueio_nao_concluido",
  "liberacao_nao_concluida",
  "convite_nao_revogado",
] as const;
export type EventoAcessoRegistrado = (typeof EVENTOS_ACESSO)[number];

/**
 * Tipos de evento gravados DENTRO das funções atômicas do banco (0190 `definir_vinculo_projeto`, 0191
 * `definir_administrador_cliente`, 0245 `definir_laboratorio_usuario`), na mesma transação da mudança. NÃO passam por `registrar_evento_acesso` (chamá-la com
 * eles dá 22023). Paridade com o texto das migrations em `lib/__tests__/evento_acesso_sql.test.ts`.
 */
export const EVENTOS_ATOMICOS = [
  "vinculo_projeto_incluido",
  "vinculo_projeto_papel_alterado",
  "vinculo_projeto_removido",
  "administrador_promovido",
  "administrador_rebaixado",
  "laboratorio_do_usuario_alterado",
] as const;
export type EventoAtomico = (typeof EVENTOS_ATOMICOS)[number];

export type EventoAcesso = EventoAcessoRegistrado | EventoAtomico;
export const EVENTO_ACESSO_LABEL: Record<EventoAcesso, string> = {
  link_senha_gerado: "Link de nova senha gerado",
  usuario_bloqueado: "Acesso do usuário bloqueado",
  usuario_desbloqueado: "Acesso do usuário liberado",
  convite_revogado: "Convite revogado",
  link_senha_nao_gerado: "Link de nova senha pedido, mas não gerado",
  bloqueio_nao_concluido: "Bloqueio do usuário pedido, mas não concluído",
  liberacao_nao_concluida: "Liberação do usuário pedida, mas não concluída",
  convite_nao_revogado: "Revogação do convite pedida, mas não concluída",
  vinculo_projeto_incluido: "Usuário incluído em um projeto",
  vinculo_projeto_papel_alterado: "Papel do usuário em um projeto alterado",
  vinculo_projeto_removido: "Usuário retirado de um projeto",
  administrador_promovido: "Usuário tornado administrador do cliente",
  administrador_rebaixado: "Papel de administrador do cliente retirado",
  laboratorio_do_usuario_alterado: "Laboratório do usuário alterado",
};

/** O que a tela mostra de uma linha `EVENTO`: título legível, nome do alvo e justificativa (se houver). */
export function descreverEvento(depois: Record<string, unknown> | null): {
  titulo: string;
  alvo: string | null;
  justificativa: string | null;
} {
  const evento = typeof depois?.evento === "string" ? depois.evento : null;
  const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
  return {
    titulo: evento ? (EVENTO_ACESSO_LABEL[evento as EventoAcesso] ?? evento) : "Evento",
    alvo: texto(depois?.alvo_nome),
    justificativa: texto(depois?.justificativa),
  };
}

/**
 * Frase legível dos eventos de vínculo usuário × projeto (0190) e do laboratório do usuário (0245), com o autor da linha. `null` para os demais eventos ou
 * quando faltam os dados. Os papéis aparecem pelo rótulo de `ROLE_LABEL`.
 */
export function descreverVinculo(autor: string | null, depois: Record<string, unknown> | null): string | null {
  const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
  const papel = (v: unknown) => {
    const t = texto(v);
    return t ? (ROLE_LABEL[t as UserRole] ?? t) : null;
  };
  const evento = texto(depois?.evento);
  const alvo = texto(depois?.alvo_nome);
  const projeto = texto(depois?.projeto_nome);
  if (!evento || !alvo || !projeto) return null;
  const quem = autor ?? "Alguém";
  const novo = papel(depois?.papel);
  const antigo = papel(depois?.papel_antes);
  if (evento === "vinculo_projeto_incluido" && novo) return `${quem} incluiu ${alvo} no projeto ${projeto} como ${novo}`;
  if (evento === "vinculo_projeto_papel_alterado" && novo && antigo)
    return `${quem} mudou o papel de ${alvo} no projeto ${projeto} de ${antigo} para ${novo}`;
  if (evento === "vinculo_projeto_removido" && antigo)
    return `${quem} retirou ${alvo} do projeto ${projeto} (tinha o papel ${antigo})`;
  if (evento === "laboratorio_do_usuario_alterado") {
    const lab = texto(depois?.laboratorio);
    const labAntes = texto(depois?.laboratorio_antes);
    if (lab && labAntes) return `${quem} mudou o laboratório de ${alvo} no projeto ${projeto} de ${labAntes} para ${lab}`;
    if (lab) return `${quem} ligou ${alvo} ao laboratório ${lab} no projeto ${projeto}`;
    if (labAntes) return `${quem} desligou ${alvo} do laboratório ${labAntes} no projeto ${projeto}`;
  }
  return null;
}

/**
 * Frase legível dos eventos de administrador do cliente (0191), com o autor da linha. `null` para os demais eventos ou
 * quando falta o nome do alvo.
 */
export function descreverAdministrador(autor: string | null, depois: Record<string, unknown> | null): string | null {
  const texto = (v: unknown) => (typeof v === "string" && v ? v : null);
  const evento = texto(depois?.evento);
  const alvo = texto(depois?.alvo_nome);
  if (!evento || !alvo) return null;
  const quem = autor ?? "Alguém";
  if (evento === "administrador_promovido") return `${quem} tornou ${alvo} administrador do cliente`;
  if (evento === "administrador_rebaixado") return `${quem} retirou de ${alvo} o papel de administrador do cliente`;
  return null;
}

export interface AuditoriaRow {
  id: string;
  ts: string;
  acao: AuditoriaAcao;
  entidade_tipo: string;
  entidade_id: string | null;
  user_id: string | null;
  autor_nome: string | null;
  antes: Record<string, unknown> | null;
  depois: Record<string, unknown> | null;
  /** Localização do dispositivo no momento do input — null em tabelas ainda não retrofitadas. */
  capturado_lat: number | null;
  capturado_lng: number | null;
}

/** Tabelas que aceitam `restaurar_versao` — mesma allowlist da migration 0037. */
export const ENTIDADES_RESTAURAVEIS = [
  "nota_fiscal",
  "lote_usinagem",
  "ensaio",
  "ensaio_campo",
  "trecho",
  "aplicacao_cbuq",
  "producao_etapa",
  "tarefa",
  "equipamento",
  "pavimento_dimensionamento",
  "fresagem_registro",
  "estoque_pilha",
] as const;
export type EntidadeRestauravel = (typeof ENTIDADES_RESTAURAVEIS)[number];

/** Um campo que mudou — o "de → para" que a trilha renderiza. */
export interface AuditoriaDiff {
  campo: string;
  antes: string | null;
  depois: string | null;
}

export interface AuditoriaFiltro {
  entidade?: string;
  acao?: AuditoriaAcao;
  userId?: string;
  desde?: string;
  ate?: string;
  pagina: number;
  porPagina: number;
}

export const AUDITORIA_POR_PAGINA = 50;

/**
 * T-209 (D6): autor de uma linha de auditoria que não resolve em `app_user` do
 * cliente corrente — na prática, o Master Admin da VDC dentro do cliente. O
 * admin do cliente vê o que foi feito, sem nome nem e-mail da pessoa.
 */
export const AUTOR_EXTERNO = "Suporte VDC (Master Admin)";

/**
 * Colunas que a trilha nunca mostra no diff.
 *
 * `atualizado_em`/`criado_em` mudam em toda escrita e afogariam o diff real
 * em ruído. Os `*_id` de chave estrangeira ficam de fora porque um UUID cru
 * não diz nada a quem audita — a mudança relevante já aparece pelo campo de
 * negócio ao lado.
 */
const CAMPOS_OCULTOS = new Set([
  "atualizado_em",
  "criado_em",
  "id",
  "tenant_id",
  "project_id",
]);

/**
 * Extrai os campos que realmente mudaram entre `antes` e `depois`.
 *
 * INSERT mostra o estado inicial (antes = null), DELETE mostra o que sumiu
 * (depois = null), UPDATE mostra só a diferença. Puro — testável sem banco.
 */
export function calcularDiff(
  antes: Record<string, unknown> | null,
  depois: Record<string, unknown> | null
): AuditoriaDiff[] {
  const chaves = new Set([
    ...Object.keys(antes ?? {}),
    ...Object.keys(depois ?? {}),
  ]);

  const diffs: AuditoriaDiff[] = [];
  for (const campo of chaves) {
    if (CAMPOS_OCULTOS.has(campo)) continue;
    const a = normalizar(antes?.[campo]);
    const d = normalizar(depois?.[campo]);
    if (a === d) continue;
    diffs.push({ campo, antes: a, depois: d });
  }
  return diffs.sort((x, y) => x.campo.localeCompare(y.campo));
}

function normalizar(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}
