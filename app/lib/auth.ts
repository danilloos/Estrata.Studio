import { cache } from "react";
import { logger } from "@/lib/logger";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerClient } from "./supabase-server";
import { ehValidadorFicha, FICHA_TRANSICOES, type UserContext } from "./ficha/status";
import { normalizarSituacao, type SituacaoObra } from "./domain/obra/escolha";
import { ehLocalizacaoAcesso, type LocalizacaoAcesso } from "./domain/obra/localizacao";
import { papelVeRelatorios } from "./admin/schema";
import { classificarErroBanco } from "./db/erro";
import { AVISO_SEM_RELATORIOS } from "./home/schema";

/**
 * Helpers de autenticação server-side + contexto de obra ativa.
 *
 * Hierarquia canônica (T-O0, 2026-07-20):
 *   tenant → projeto (CONCESSÃO) → obra (UNIDADE DE CONTROLE) → lançamentos
 *
 * Cookie `pavicycle_obra_id`:
 *   - Gravado após seleção na escolha de obra (`/obras`, server action).
 *   - Lido por Server Components para escopo queries à obra ativa.
 *   - Validade 1 ano, SameSite=Lax, Secure em produção.
 *
 * `requireUser()` / `requireActiveObra()`:
 *   - Server-only. Redirecionam para /login se faltar contexto.
 *   - Use no topo de layouts/páginas protegidas.
 *
 * Membership = hierárquico: `projeto_membership` PERMANECE (acesso à
 * concessão). Granularidade de obra vive em `obra_empreiteira` (T-U3) e
 * `spot_check_acesso` (T-U4) — NÃO criar `obra_membership` (decisão 2026-07-20).
 */

export { ACTIVE_OBRA_COOKIE } from "./auth-cookie";
import { ACTIVE_OBRA_COOKIE } from "./auth-cookie";

const COOKIE_OPTS = {
  path: "/",
  maxAge: 60 * 60 * 24 * 365, // 1 ano
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  httpOnly: true,
};

export interface ObraSummary {
  id: string;
  nome: string;
  codigo: string | null;
  role: string;
  /** ID do projeto (concessão) pai — para queries que ainda precisam dele. */
  projeto_id: string;
  /** Situação da obra (ativa, pausada, encerrada): a parada não aceita lançamento novo (0263). */
  situacao?: SituacaoObra;
  /** Nome do projeto pai (concessão) — para exibir na UI. */
  projeto_nome: string;
  /** Código do projeto pai, se houver. */
  projeto_codigo: string | null;
  /** T-281: TH, lote do TH, obra principal (se for acesso) e tipo. Ausentes até a migration 0166 rodar. */
  trecho_homogeneo_id?: string | null;
  trecho_homogeneo_codigo?: string | null;
  trecho_homogeneo_lote_id?: string | null;
  obra_principal_id?: string | null;
  tipo_catalogo?: string | null;
  /** T-282: estado da localização do acesso (nulo fora de acesso). Ausente até a migration 0171 rodar. */
  localizacao_estado?: LocalizacaoAcesso | null;
  /** Migration 0198: contrato da obra (texto curto); nulo = não cadastrado. Ausente até a migration rodar. */
  contrato?: string | null;
}

/**
 * Obtém o ID da obra ativa a partir do cookie. Server-only.
 */
export async function getActiveObraId(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(ACTIVE_OBRA_COOKIE)?.value ?? null;
}

/**
 * Grava a obra ativa no cookie. Server action / route handler.
 */
export async function setActiveObraId(obraId: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_OBRA_COOKIE, obraId, COOKIE_OPTS);
}

/**
 * Limpa o cookie de obra ativa (logout / troca de obra).
 */
export async function clearActiveObraId(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(ACTIVE_OBRA_COOKIE);
}

/**
 * Lista obras acessíveis pelo usuário autenticado.
 *
 * Estratégia (hierárquica):
 *   1. Busca `projeto_membership` do usuário → lista de projeto_ids.
 *   2. Busca todas as obras cujo `projeto_id` está nessa lista (RLS já
 *      filtra por `user_has_project(projeto_id)`).
 *   3. JOIN com `projeto` para incluir nome/código da concessão.
 *   4. Tenant_admin (com ou sem memberships): busca todas as obras do
 *      tenant; role da membership quando houver, senão "admin".
 *
 * Retorna `null` se não houver usuário logado (chamador decide redirecionar).
 */
const COLUNAS_OBRA = "id, nome, codigo, projeto_id, projeto(nome, codigo)";
const COLUNAS_OBRA_TH =
  "id, nome, codigo, status, projeto_id, trecho_homogeneo_id, obra_principal_id, tipo_catalogo, projeto(nome, codigo), trecho_homogeneo(codigo, lote_concessao_id)";
/** T-282: a mesma leitura mais o estado da localização (migration 0171). */
const COLUNAS_OBRA_TH_T282 = COLUNAS_OBRA_TH.replace("tipo_catalogo,", "tipo_catalogo, localizacao_estado,");
/** Migration 0198: a mesma leitura mais o contrato da obra (a ficha do assistente nasce com ele). */
const COLUNAS_OBRA_CONTRATO = COLUNAS_OBRA_TH_T282.replace("localizacao_estado,", "localizacao_estado, contrato,");

type ThJoin = { codigo: string; lote_concessao_id: string | null };
interface ObraRow {
  id: string;
  nome: string;
  codigo: string | null;
  status?: string | null;
  projeto_id: string;
  projeto: unknown;
  trecho_homogeneo_id?: string | null;
  obra_principal_id?: string | null;
  tipo_catalogo?: string | null;
  localizacao_estado?: string | null;
  contrato?: string | null;
  trecho_homogeneo?: ThJoin | ThJoin[] | null;
}

/**
 * Falha de leitura NÃO vira lista vazia: a tela leria "sem obras vinculadas". A exceção sobe
 * para o `error.tsx` (ErrorState com "Tentar de novo"). `[]` = leitura ok e sem obras.
 */
function falhaLeituraObras(err: { message?: string }, etapa: string): Error {
  logger.warn({ err, classe: classificarErroBanco(err) }, `[auth] listAccessibleObras (${etapa})`);
  return new Error(`Falha ao ler as obras (${etapa})`);
}

export async function listAccessibleObras(): Promise<ObraSummary[] | null> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  // Passo 1: memberships do usuário (RLS já filtra por user_id via JWT).
  // T-11.4: checar is_tenant_admin antes de rotular role:"admin".
  // T-209: via `is_tenant_admin()` e não pela linha `app_user`, que a RLS
  // esconde do Master Admin enquanto ele assume outro cliente.
  // As duas leituras não dependem uma da outra: saem juntas (uma espera só).
  const [{ data: memberships, error: mErr }, { data: ehAdmin }] = await Promise.all([
    supabase.from("projeto_membership").select("projeto_id, role").eq("user_id", user.id),
    supabase.rpc("is_tenant_admin"),
  ]);

  if (mErr) {
    throw falhaLeituraObras(mErr, "memberships");
  }

  let projetoIds: string[];
  let roleByProjeto: Map<string, string>;

  const isTenantAdmin = Boolean(ehAdmin);

  // D-B (2026-09-28): o admin do cliente vê TODAS as concessões mesmo tendo
  // membership em alguma — antes, 1 membership prendia o admin a ela.
  if (memberships && memberships.length > 0 && !isTenantAdmin) {
    projetoIds = memberships.map((m) => m.projeto_id);
    roleByProjeto = new Map(memberships.map((m) => [m.projeto_id, m.role]));
  } else {
    // Todos os projetos que a RLS libera (`projeto_select` abre o tenant
    // inteiro para o tenant_admin).
    const { data: tenantProjects, error: tErr } = await supabase
      .from("projeto")
      .select("id, nome, codigo");

    if (tErr) {
      throw falhaLeituraObras(tErr, "tenant");
    }

    const fallbackRole = isTenantAdmin ? "admin" : "operador";
    const roleDaMembership = new Map((memberships ?? []).map((m) => [m.projeto_id, m.role]));
    projetoIds = (tenantProjects ?? []).map((p) => p.id);
    roleByProjeto = new Map(projetoIds.map((id) => [id, roleDaMembership.get(id) ?? fallbackRole]));
  }

  if (projetoIds.length === 0) return [];

  // Passo 2: obras dos projetos (RLS valida via user_has_project no pai).
  const lerObras = (colunas: string) =>
    supabase.from("obra").select(colunas).in("projeto_id", projetoIds).is("excluido_em", null);
  let { data: obrasRaw, error: oErr } = await lerObras(COLUNAS_OBRA_CONTRATO);
  // 0198: o app pode subir antes da migration do contrato: erro que cita a coluna -> relê sem ela.
  if (oErr && /contrato/.test(oErr.message ?? "")) ({ data: obrasRaw, error: oErr } = await lerObras(COLUNAS_OBRA_TH_T282));
  // T-282: o app pode subir antes da migration 0171: erro que cita a coluna nova -> relê sem ela.
  if (oErr && /localizacao_estado/.test(oErr.message ?? "")) ({ data: obrasRaw, error: oErr } = await lerObras(COLUNAS_OBRA_TH));
  // T-281: o app pode subir antes da migration 0166 (coluna/tabela ausente): relê com as colunas antigas.
  if (oErr) ({ data: obrasRaw, error: oErr } = await lerObras(COLUNAS_OBRA));
  const obras = obrasRaw as unknown as ObraRow[] | null;

  if (oErr) {
    throw falhaLeituraObras(oErr, "obras");
  }

  return (obras ?? []).map((o) => {
    // Supabase retorna o JOIN como array (mesmo em FK 1:1); pegamos [0].
    const projetoJoin = o.projeto as unknown as
      | { nome: string; codigo: string | null }
      | { nome: string; codigo: string | null }[]
      | null;
    const projeto = Array.isArray(projetoJoin)
      ? projetoJoin[0] ?? null
      : projetoJoin;
    return {
      id: o.id,
      nome: o.nome,
      codigo: o.codigo,
      role: roleByProjeto.get(o.projeto_id) ?? "operador",
      projeto_id: o.projeto_id,
      projeto_nome: projeto?.nome ?? "—",
      projeto_codigo: projeto?.codigo ?? null,
      ...(o.status ? { situacao: normalizarSituacao(o.status) } : {}),
      ...camposHierarquia(o),
      ...("contrato" in o ? { contrato: o.contrato ?? null } : {}),
    };
  });
}

/** Campos T-281; só entram quando a leitura nova funcionou (ausentes = migration pendente). */
function camposHierarquia(o: ObraRow): Partial<ObraSummary> {
  if (!("trecho_homogeneo_id" in o)) return {};
  const th = Array.isArray(o.trecho_homogeneo) ? o.trecho_homogeneo[0] : o.trecho_homogeneo;
  return {
    trecho_homogeneo_id: o.trecho_homogeneo_id ?? null,
    trecho_homogeneo_codigo: th?.codigo ?? null,
    trecho_homogeneo_lote_id: th?.lote_concessao_id ?? null,
    obra_principal_id: o.obra_principal_id ?? null,
    tipo_catalogo: o.tipo_catalogo ?? null,
    ...("localizacao_estado" in o
      ? { localizacao_estado: ehLocalizacaoAcesso(o.localizacao_estado) ? o.localizacao_estado : null }
      : {}),
  };
}

/**
 * Exige usuário autenticado. Redireciona para /login caso contrário.
 */
export async function requireUser() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }
  return user;
}

/**
 * Exige obra ativa no cookie. Redireciona para /obras (escolha de obra, T-207)
 * caso o usuário esteja logado mas sem obra selecionada, **ou** caso o
 * cookie aponte para uma obra que o usuário não acessa (T-45 — defesa em
 * profundidade: `setActiveObraIdAction` já valida antes de gravar o cookie,
 * mas nada impede editar o cookie manualmente no browser para um `obra_id`
 * arbitrário; sem esta checagem, RLS vira o único ponto de falha para
 * dezenas de Server Actions que dependem só de `requireActiveObra()`).
 *
 * Pré-requisito: chamar após `requireUser()` ou equivalente.
 */
export async function requireActiveObra(): Promise<string> {
  const obraCookie = (await cookies()).get(ACTIVE_OBRA_COOKIE)?.value;
  if (!obraCookie) {
    redirect("/obras");
  }

  if (!(await usuarioTemObra(obraCookie))) {
    redirect("/obras");
  }

  return obraCookie;
}

/**
 * `user_has_obra` uma vez por pedido (`cache()` do React: vale só dentro do pedido, nunca entre pedidos nem entre
 * usuários). O layout e a página perguntam o mesmo. Erro na RPC nega.
 */
const usuarioTemObra = cache(async (obra: string): Promise<boolean> => {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("user_has_obra", { p_obra: obra });
  return !error && Boolean(data);
});

/**
 * Começa, no topo do pedido, as perguntas que o layout e a página vão fazer logo depois sobre a obra do cookie
 * (`user_has_obra` e, se pedido, `pode_ver_relatorios`), para elas irem junto com as outras do layout. O `cache()`
 * guarda a resposta do pedido: `requireActiveObra` e `exigirVerRelatorios` a acham pronta. Não decide nada, não
 * redireciona e não rejeita: sem cookie ou com falha, `requireActiveObra`/`exigirVerRelatorios` perguntam e decidem.
 */
export async function aquecerObraAtiva(opcoes?: { relatorios?: boolean }): Promise<void> {
  try {
    const obra = (await cookies()).get(ACTIVE_OBRA_COOKIE)?.value;
    if (!obra) return;
    await Promise.all([usuarioTemObra(obra), opcoes?.relatorios ? podeVerRelatorios(obra) : undefined]);
  } catch {
    // quem decide pergunta de novo
  }
}

/**
 * Contexto completo da obra ativa: `{ obraId, projetoId }`.
 *
 * Usado por queries que tocam tabelas ainda escopadas por `projeto_id`
 * (ex.: `projeto_dosagem` que PERMANECE no nível de concessão por decisão
 * T-O0). O caller passa `projetoId` para filtros `projeto_dosagem.project_id`
 * e `obraId` para filtros `lote_usinagem.obra_id` etc.
 *
 * Redireciona para /obras se não houver obra ativa (igual `requireActiveObra`).
 * Retorna `projetoId: null` se a obra não existir mais (RLS bloqueou ou foi
 * deletada) — o caller decide como tratar (tipicamente: empty list).
 */
export async function getActiveObraContext(): Promise<{
  obraId: string;
  projetoId: string | null;
}> {
  const obraId = await requireActiveObra();
  const supabase = await createServerClient();
  const { data } = await supabase
    .from("obra")
    .select("projeto_id")
    .eq("id", obraId)
    .maybeSingle();
  return { obraId, projetoId: data?.projeto_id ?? null };
}

// ----------------------------------------------------------------------------
// Decisão de permissão compartilhada (CLAUDE.md §SEC-5 item 4; AUD-C).
// Antes em `lib/admin/_shared.ts` (`autorizar`, `podeAdministrar`) e
// `lib/ficha/queries.ts` (`resolveUserContext`). Botão e action usam a mesma
// função; não reescrever a conta com `is_tenant_admin || ...` em outro lugar.
// ----------------------------------------------------------------------------

/**
 * Contexto de autorização, lido com RLS ligada.
 *
 * `tenantId` é o tenant EFETIVO (o impersonado, quando o superadmin está
 * dentro de outro cliente) — é ele que define o escopo de escrita.
 */
export async function autorizar(): Promise<{
  userId: string;
  tenantId: string | null;
  isTenantAdmin: boolean;
  isPlatformAdmin: boolean;
} | null> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const [{ data: appUser }, { data: isPlatform }, { data: tenant }] =
    await Promise.all([
      supabase
        .from("app_user")
        .select("is_tenant_admin")
        .eq("id", user.id)
        .maybeSingle(),
      supabase.rpc("is_platform_admin"),
      supabase.from("tenant").select("id").maybeSingle(),
    ]);

  return {
    userId: user.id,
    tenantId: (tenant?.id as string | undefined) ?? null,
    isTenantAdmin: Boolean(appUser?.is_tenant_admin),
    isPlatformAdmin: Boolean(isPlatform),
  };
}

export function podeAdministrar(ctx: Awaited<ReturnType<typeof autorizar>>): boolean {
  return Boolean(ctx && (ctx.isTenantAdmin || ctx.isPlatformAdmin));
}

/**
 * Só o administrador do próprio cliente. Para o que o banco confere com `is_tenant_admin()` e recusa ao
 * administrador da plataforma (ex.: descarte de arquivo de superfície): a tela não mostra o que o banco nega.
 */
export function podeAdministrarCliente(ctx: Awaited<ReturnType<typeof autorizar>>): boolean {
  return Boolean(ctx?.isTenantAdmin);
}

/**
 * Resolve UserContext (is_tenant_admin, is_gestor_obra) para o state machine.
 *
 *   - `is_tenant_admin` via `is_tenant_admin()` RPC.
 *   - `is_gestor_obra` via `user_is_gestor_for_obra(obra_id)` RPC.
 *
 * Falha silenciosa: em erro, retorna false em ambos (deny by default).
 */
export async function resolveUserContext(
  supabase: Awaited<ReturnType<typeof createServerClient>>,
  _userId: string,
  obraId: string
): Promise<UserContext> {
  const [admin, gestor] = await Promise.all([
    supabase.rpc("is_tenant_admin"),
    supabase.rpc("user_is_gestor_for_obra", { p_obra: obraId }),
  ]);

  if (admin.error) {
    logger.warn({ err: admin.error }, "[ficha.resolveUserContext.is_tenant_admin]");
  }
  if (gestor.error) {
    logger.warn({ err: gestor.error }, "[ficha.resolveUserContext.user_is_gestor_for_obra]");
  }

  return {
    is_tenant_admin: Boolean(admin.data) && !admin.error,
    is_gestor_obra: Boolean(gestor.data) && !gestor.error,
  };
}

/**
 * T-214 D2 (DECISAO-32 item 7): espelha `pode_escrever_obra` (migration 0112).
 * Admin do tenant ou papel de lista fechada na obra: owner, admin, gestor ou
 * operador (T-250, migration 0127). `leitor`, `fiscal_usina` e `apontador` NAO
 * escrevem em geral; os dois da usina tem `podeFiscalizarUsina`/`podeApontar`.
 * O banco ja bloqueia; a UI usa esta funcao para esconder os controles.
 * Sem obra ou com erro na RPC, nega (deny by default).
 */
/** Frase que as actions devolvem quando `podeEscrever()` nega (T-214 D2). */
export const SO_CONSULTA = "Seu papel nesta obra é só de consulta. Peça a um gestor para fazer a alteração.";

export async function podeEscrever(obraId?: string | null): Promise<boolean> {
  const obra = obraId ?? (await getActiveObraId());
  if (!obra) return false;
  return lerPodeEscrever(obra);
}

/** Uma ida por obra e por pedido (`cache()` do React, nunca entre pedidos). A obra é resolvida fora, antes da chave. */
const lerPodeEscrever = cache(async (obra: string): Promise<boolean> => {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_escrever_obra", { p_obra: obra });
  if (error) {
    logger.warn({ err: error }, "[auth.podeEscrever]");
    return false;
  }
  return Boolean(data);
});

/** Frase da exportação recusada (HTTP 403) a quem não vê relatórios (P-04). */
export const SEM_ACESSO_RELATORIOS =
  "Seu papel nesta obra não dá acesso a relatórios (fichas de ensaio, indicadores e não conformidades).";

/**
 * P-04 (decisão do dono, 2026-12-14): "Ver relatórios" — fichas de ensaio, indicadores de qualidade e
 * quadro de NC. Admin do cliente, ou papel de `PAPEIS_VER_RELATORIOS` na obra (fiscal da usina e
 * apontador não). Espelha `pode_ver_relatorios` (migration 0176), que as políticas de leitura usam.
 * Página, exportação, action e menu usam esta regra (SEC-5 item 4). Sem obra ou com erro na RPC, nega.
 * Banco ainda sem a 0176 (o app sobe antes da migration): a mesma regra pelo papel cadastrado.
 */
export async function podeVerRelatorios(obraId?: string | null): Promise<boolean> {
  const obra = obraId ?? (await getActiveObraId());
  if (!obra) return false;
  return lerPodeVerRelatorios(obra);
}

/**
 * "Ver relatórios" numa concessão, para o que não tem obra (laudo do testemunho). O papel vale na concessão inteira: uma
 * obra dela responde por todas. Sem concessão, sem obra ou com erro, nega.
 */
export async function podeVerRelatoriosConcessao(projetoId: string): Promise<boolean> {
  if (!projetoId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("obra").select("id").eq("projeto_id", projetoId).limit(1).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[auth.podeVerRelatoriosConcessao]");
    return false;
  }
  const obra = (data as { id?: string } | null)?.id;
  return obra ? podeVerRelatorios(obra) : false;
}

/**
 * "Ver e informar valor em reais da produção e da medição" (migration 0271): administrador do cliente e gestor da obra,
 * o mesmo conjunto que fecha o período. Espelha `pode_ver_valor_obra(p_obra)`; erro ou obra vazia nega.
 */
export async function podeVerValor(obraId: string): Promise<boolean> {
  if (!obraId) return false;
  return lerPodeVerValor(obraId);
}

const lerPodeVerValor = cache(async (obra: string): Promise<boolean> => {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_ver_valor_obra", { p_obra: obra });
  if (error) {
    logger.warn({ err: error }, "[auth.podeVerValor]");
    return false;
  }
  return Boolean(data);
});

/** Uma resposta por obra e por pedido (`cache()` do React, nunca entre pedidos). */
const lerPodeVerRelatorios =cache(async (obra: string): Promise<boolean> => {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_ver_relatorios", { p_obra: obra });
  if (!error) return Boolean(data);
  if (classificarErroBanco(error) !== "funcao_inexistente") {
    logger.warn({ err: error }, "[auth.podeVerRelatorios]");
    return false;
  }
  const { data: admin } = await supabase.rpc("is_tenant_admin");
  if (admin) return true;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: o } = await supabase.from("obra").select("projeto_id").eq("id", obra).maybeSingle();
  const projetoId = (o as { projeto_id?: string } | null)?.projeto_id;
  if (!user || !projetoId) return false;
  const { data: m } = await supabase
    .from("projeto_membership")
    .select("role")
    .eq("projeto_id", projetoId)
    .eq("user_id", user.id)
    .maybeSingle();
  return papelVeRelatorios((m as { role?: string } | null)?.role);
});

/**
 * Topo das páginas de relatório. Sem obra ativa válida, vai para `/obras` (`requireActiveObra`); quem não
 * vê relatórios nela volta para `/home`, o mesmo destino do `requireAdmin` nas telas da administração.
 * Devolve a obra ativa. As duas perguntas saem juntas (uma espera só); a de obra vale primeiro, e a de relatórios
 * sobre uma obra que a pessoa não tem só devolve "não".
 */
export async function exigirVerRelatorios(): Promise<string> {
  const obra = (await cookies()).get(ACTIVE_OBRA_COOKIE)?.value;
  if (!obra) redirect("/obras");
  const [temObra, ve] = await Promise.all([usuarioTemObra(obra), podeVerRelatorios(obra)]);
  if (!temObra) redirect("/obras");
  if (!ve) redirect(`/home?aviso=${AVISO_SEM_RELATORIOS}`);
  return obra;
}

/**
 * T-281 J2 (DECISÃO-128): escrever numa CONCESSÃO, sem olhar a obra ativa. Espelha
 * `pode_escrever_projeto` (migration 0127). Sem concessão ou com erro na RPC, nega.
 */
export async function podeEscreverConcessao(projetoId: string): Promise<boolean> {
  if (!projetoId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_escrever_projeto", { p_projeto: projetoId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeEscreverConcessao]");
    return false;
  }
  return Boolean(data);
}

/** Concessões em que a pessoa vê e cadastra preço (0270, `projetos_ve_preco()`). Erro na RPC nega tudo. */
async function projetosQueVePreco(supabase: Awaited<ReturnType<typeof createServerClient>>): Promise<string[]> {
  const { data, error } = await supabase.rpc("projetos_ve_preco");
  if (error) {
    logger.warn({ err: error }, "[auth.projetosQueVePreco]");
    return [];
  }
  return Array.isArray(data) ? data.map(String) : [];
}

/**
 * Ver e cadastrar contrato, serviço e preço numa concessão. Espelha `projetos_ve_preco()` (migration 0270).
 * Botão, tela e action usam esta função (SEC-5 item 4). Sem concessão ou com erro, nega.
 */
export async function podeVerPreco(projetoId: string): Promise<boolean> {
  if (!projetoId) return false;
  const supabase = await createServerClient();
  return (await projetosQueVePreco(supabase)).includes(projetoId);
}

/** A pessoa está ligada a uma empresa (linha dela em `usuario_empresa`): lê os contratos da empresa, sem escrever. */
export async function temEmpresa(): Promise<boolean> {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return false;
  const { data, error } = await supabase.from("usuario_empresa").select("id").eq("user_id", user.id).limit(1);
  if (error) {
    logger.warn({ err: error }, "[auth.temEmpresa]");
    return false;
  }
  return Array.isArray(data) && data.length > 0;
}

/** Abre a tela de contratos: vê preço em alguma concessão ou tem empresa ligada. */
export async function podeVerContratos(): Promise<boolean> {
  const supabase = await createServerClient();
  if ((await projetosQueVePreco(supabase)).length > 0) return true;
  return temEmpresa();
}

/**
 * T-281 J2 (DECISÃO-128): escrever num furo vale pela concessão DO FURO (lida pela sessão do
 * usuário, então a RLS esconde furo alheio), nunca pela obra ativa. Sem linha ou com erro, nega.
 * Botão e action usam esta função (SEC-5 item 4).
 */
export async function podeEscreverSondagem(sondagemId: string): Promise<boolean> {
  if (!sondagemId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("sondagem").select("projeto_id").eq("id", sondagemId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[auth.podeEscreverSondagem]");
    return false;
  }
  const projetoId = (data as { projeto_id?: string } | null)?.projeto_id;
  return projetoId ? podeEscreverConcessao(projetoId) : false;
}

/**
 * Laboratório (migration 0226): receber remessa de testemunho numa CONCESSÃO. Laboratório da concessão ou quem
 * escreve nela (escritório). Espelha `pode_receber_remessa`. Despachar remessa NÃO passa por aqui: é `podeEscreverConcessao`.
 * Sem concessão ou com erro na RPC, nega.
 */
export async function podeReceberRemessa(projetoId: string): Promise<boolean> {
  if (!projetoId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_receber_remessa", { p_projeto: projetoId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeReceberRemessa]");
    return false;
  }
  return Boolean(data);
}

/**
 * Reserva de códigos de testemunho (0231): anular um código reservado e não usado. Gestor ou administrador da concessão.
 * Reservar é `podeEscreverConcessao`. Espelha `pode_anular_codigo_testemunho`. Sem concessão ou com erro na RPC, nega.
 */
export async function podeAnularCodigoTestemunho(projetoId: string): Promise<boolean> {
  if (!projetoId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_anular_codigo_testemunho", { p_projeto: projetoId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeAnularCodigoTestemunho]");
    return false;
  }
  return Boolean(data);
}

/**
 * Testemunho (0232): reabrir um testemunho extraído por engano. Gestor ou administrador da concessão (mesmos papéis de
 * anular código). Espelha `pode_reabrir_testemunho`; o banco confere de novo dentro de `testemunho_reabrir`. Botão e
 * action usam esta função. Sem concessão ou com erro na RPC, nega.
 */
export async function podeReabrirTestemunho(projetoId: string): Promise<boolean> {
  if (!projetoId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_reabrir_testemunho", { p_projeto: projetoId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeReabrirTestemunho]");
    return false;
  }
  return Boolean(data);
}

/**
 * Envio de testemunhos ao laboratório (0244): retirar peça ou cancelar o envio já despachado. Gestor ou administrador da
 * concessão. Espelha `pode_cancelar_remessa`; o banco confere de novo. Botão e action usam esta função. Despachar é
 * `podeEscreverConcessao`. Sem concessão ou com erro na RPC, nega.
 */
export async function podeCancelarRemessa(projetoId: string): Promise<boolean> {
  if (!projetoId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_cancelar_remessa", { p_projeto: projetoId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeCancelarRemessa]");
    return false;
  }
  return Boolean(data);
}

/**
 * Laboratório (0226): preencher ficha de ensaio na obra (criar e editar em rascunho, em coleta e em ensaio). Quem escreve
 * na obra ou o laboratório da concessão da obra. Espelha `pode_preencher_ficha`. Validar é `podeValidarFicha`.
 */
export async function podePreencherFicha(obraId?: string | null): Promise<boolean> {
  return podePorRpc("pode_preencher_ficha", obraId);
}

/**
 * Amostra colhida (0254): registrar amostra na obra e despachar o envio dela. Quem escreve na obra, o apontador, o fiscal da
 * usina e o laboratório ligado à concessão. Espelha `pode_registrar_amostra`. Receber é `podeReceberRemessa`; cancelar e
 * decidir, `podeCancelarRemessa`.
 */
export async function podeRegistrarAmostra(obraId: string): Promise<boolean> {
  return podePorRpc("pode_registrar_amostra", obraId);
}

/** Laboratório (0226): ver as fichas da obra. Quem vê relatórios ou o laboratório da concessão. Espelha `pode_ver_fichas`. */
export async function podeVerFichas(obraId?: string | null): Promise<boolean> {
  return podePorRpc("pode_ver_fichas", obraId);
}

/**
 * Laboratório (0227): quem tem SÓ o vínculo de laboratório (sem papel de escritório em nenhuma concessão). Esse usuário
 * não tem obra ativa: as telas de ficha tiram a obra da própria ficha. Espelha `eh_so_laboratorio`. Erro na RPC = não
 * (cai no caminho dos outros papéis, que o banco já guarda).
 */
export const ehSoLaboratorio = cache(async (): Promise<boolean> => {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("eh_so_laboratorio");
  if (error) {
    logger.warn({ err: error }, "[auth.ehSoLaboratorio]");
    return false;
  }
  return Boolean(data);
});

/**
 * Obra das actions e telas de UMA ficha. Laboratório: a obra da ficha (RLS: só enxerga as da concessão dele; ficha
 * invisível volta para a lista). Os outros papéis: a obra ativa do cookie, como sempre (`requireActiveObra`).
 */
export async function requireObraDaFicha(fichaId: string): Promise<string> {
  if (!(await ehSoLaboratorio())) return requireActiveObra();
  const obra = await obraDaFicha(fichaId);
  if (!obra) redirect("/fichas");
  return obra;
}

/** Obra da ficha, lida pela sessão (a RLS esconde ficha fora da concessão). Sem redirecionar: nulo se não vê ou se falhar. */
export async function obraDaFicha(fichaId: string): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("ficha_en_saio").select("obra_id").eq("id", fichaId).maybeSingle();
  if (error) {
    logger.warn({ err: error }, "[auth.obraDaFicha]");
    return null;
  }
  return (data as { obra_id?: string | null } | null)?.obra_id ?? null;
}

/**
 * O que a pessoa baixa da ficha na obra (0228). Validada: PDF e planilha, para quem vê a ficha. Reprovada: só o PDF
 * (com marca), para quem vê a ficha. Demais situações: só o PDF (com marca), para quem preenche E vê. Nunca planilha
 * antes de validar. Espelha `registrar_emissao_ficha`. Botão e rota usam esta função (SEC-5 item 4). Erro = nega.
 */
export async function exportacoesDaFicha(
  obraId: string,
  status: string
): Promise<{ pdf: boolean; xlsx: boolean }> {
  const nada = { pdf: false, xlsx: false };
  if (!obraId || !(await podeVerFichas(obraId))) return nada;
  if (status === "validado") return { pdf: true, xlsx: true };
  if (status === "reprovado") return { pdf: true, xlsx: false };
  return { pdf: await podePreencherFicha(obraId), xlsx: false };
}

/**
 * Descartar ficha (0227). Quem escreve na obra: como antes (a tela já limita pelo status). Laboratório (preenche, não
 * escreve): só o PRÓPRIO rascunho, o que ele criou. Espelha a política `ficha_laboratorio_descartar` e o gatilho
 * `fn_ficha_laboratorio_sem_decisao`. Botão e action usam esta função (SEC-5 item 4).
 */
export async function podeDescartarFicha(
  obraId: string,
  ficha: { status: string; criado_por: string | null },
  userId: string
): Promise<boolean> {
  if (await podeEscrever(obraId)) return true;
  if (!(await podePreencherFicha(obraId))) return false;
  return ficha.status === "rascunho" && ficha.criado_por !== null && ficha.criado_por === userId;
}

/**
 * Equipamento e lote da ficha (0227, DECISÃO-373). Quem escreve na obra: como antes. Laboratório: só na ficha que ele
 * abriu (`criado_por` = ele). Espelha a política de `ficha_equipamento` e o gatilho `fn_ficha_laboratorio_lote`.
 * Botão e action usam esta função (SEC-5 item 4).
 */
export async function podeLigarEquipamentoLote(
  obraId: string,
  ficha: { criado_por: string | null },
  userId: string
): Promise<boolean> {
  if (await podeEscrever(obraId)) return true;
  if (!(await podePreencherFicha(obraId))) return false;
  return ficha.criado_por !== null && ficha.criado_por === userId;
}

const ESTADOS_PREENCHIMENTO = ["rascunho", "em_coleta", "em_ensaio"] as const;

/**
 * Mudar o status da ficha (0227). Quem escreve na obra: segue a máquina de estados da action e o banco. Laboratório
 * (preenche, não escreve): anda entre rascunho, em coleta e em ensaio (nos dois sentidos, ficha própria ou de colega) e
 * descarta o próprio rascunho; nunca valida, reprova, repete nem reabre. Espelha `fn_ficha_laboratorio_sem_decisao`.
 * Botão e action usam esta função (SEC-5 item 4).
 */
export async function podeTransitarFicha(
  obraId: string,
  ficha: { status: string; criado_por: string | null },
  destino: string,
  userId: string
): Promise<boolean> {
  if (await podeEscrever(obraId)) return true;
  if (!(await podePreencherFicha(obraId))) return false;
  if (destino === "descartado") return podeDescartarFicha(obraId, ficha, userId);
  const de = ficha.status as (typeof ESTADOS_PREENCHIMENTO)[number];
  const para = destino as (typeof ESTADOS_PREENCHIMENTO)[number];
  return (
    ESTADOS_PREENCHIMENTO.includes(de) &&
    ESTADOS_PREENCHIMENTO.includes(para) &&
    (FICHA_TRANSICOES[de] as readonly string[]).includes(para)
  );
}

/**
 * Validar, reprovar, mandar repetir ou reabrir ficha: administrador do cliente ou gestor da obra (`ehValidadorFicha`).
 * O laboratório nunca valida. Botão e action usam esta função (SEC-5 item 4). Sem obra, nega; erro na RPC nega.
 */
export async function podeValidarFicha(obraId: string): Promise<boolean> {
  if (!obraId) return false;
  const supabase = await createServerClient();
  return ehValidadorFicha(await resolveUserContext(supabase, "", obraId));
}

/**
 * Cancelar moldagem de concreto (0235): administrador do cliente ou gestor da obra, a mesma regra de validar ficha
 * (`concreto_cancelar_moldagem` confere `is_tenant_admin() or user_is_gestor_for_obra`). Botão e action usam esta função.
 */
export const podeCancelarMoldagem = podeValidarFicha;

/**
 * T-272 F7 (DECISÃO-109): reabrir período de medição fechado — admin do cliente ou gestor da obra.
 * Espelha a regra da trigger `fn_periodo_medicao_immutable` (migration 0163: `is_tenant_admin()` ou
 * `user_is_gestor_for_obra(obra)`); botão e action usam esta função (SEC-5 item 4). Erro na RPC nega.
 */
export async function podeReabrirPeriodo(obraId?: string | null): Promise<boolean> {
  const obra = obraId ?? (await getActiveObraId());
  if (!obra) return false;
  const supabase = await createServerClient();
  const [admin, gestor] = await Promise.all([
    supabase.rpc("is_tenant_admin"),
    supabase.rpc("user_is_gestor_for_obra", { p_obra: obra }),
  ]);
  if (admin.error || gestor.error) {
    logger.warn({ err: admin.error ?? gestor.error }, "[auth.podeReabrirPeriodo]");
    return false;
  }
  return Boolean(admin.data) || Boolean(gestor.data);
}

/**
 * T-250: cadastrar, editar e ligar usina — admin do cliente OU gestor da obra.
 * Espelha a RLS de `usina`/`usina_obra` e `criar_usina` (migrations 0127/0128).
 * Botao e action usam esta funcao (SEC-5 item 4). Erro na RPC nega.
 */
export async function podeGerirUsina(obraId?: string | null): Promise<boolean> {
  const obra = obraId ?? (await getActiveObraId());
  if (!obra) return false;
  return adminOuGestorDaObra(obra);
}

/**
 * Fonte única de "obras que posso gerir" (usina, habilitação de empreiteira):
 * `is_tenant_admin()` OU a obra estar em `gestor_obra_ids()` (gestor, admin ou
 * OWNER do projeto, migration 0118), a mesma regra das policies. Duas RPCs, sem
 * laço por obra e sem comparar papel com texto. Erro em qualquer RPC nega tudo.
 */
async function regraGestaoDeObras(): Promise<{ admin: boolean; gestorDe: ReadonlySet<string> } | null> {
  const supabase = await createServerClient();
  const [admin, gestor] = await Promise.all([supabase.rpc("is_tenant_admin"), supabase.rpc("gestor_obra_ids")]);
  if (admin.error || gestor.error) {
    logger.warn({ err: admin.error ?? gestor.error }, "[auth.regraGestaoDeObras]");
    return null;
  }
  const ids = Array.isArray(gestor.data) ? (gestor.data as unknown[]).map(String) : [];
  return { admin: Boolean(admin.data), gestorDe: new Set(ids) };
}

async function adminOuGestorDaObra(obraId: string): Promise<boolean> {
  const regra = await regraGestaoDeObras();
  return Boolean(regra && (regra.admin || regra.gestorDe.has(obraId)));
}

/** Das obras dadas (ex.: `listAccessibleObras`), as que o usuário pode gerir; mesma regra de `adminOuGestorDaObra`. */
export async function obrasQuePossoGerir<T extends { id: string }>(obras: readonly T[]): Promise<T[]> {
  const regra = await regraGestaoDeObras();
  if (!regra) return [];
  return regra.admin ? [...obras] : obras.filter((o) => regra.gestorDe.has(o.id));
}

/**
 * T-250.2e (DECISÃO-75): habilitar empreiteira em obra (`obra_empreiteira`).
 * Espelha a policy `oe_manage` (0012/0134): admin do cliente OU gestor/admin/owner
 * do projeto da obra (`gestor_obra_ids`). Botão, página e action usam a mesma
 * regra (SEC-5 item 4); erro na RPC nega.
 */
export async function podeHabilitarEmpreiteira(obraId: string): Promise<boolean> {
  if (!obraId) return false;
  return adminOuGestorDaObra(obraId);
}

/** Confirmar densidade medida em campo: espelha a política `densidade_obra_insert` (0265). */
export async function podeConfirmarDensidade(obraId: string): Promise<boolean> {
  return adminOuGestorDaObra(obraId);
}

/** Habilitar laboratório na obra: espelha a política `ol_manage` de `obra_laboratorio`. */
export async function podeHabilitarLaboratorio(obraId: string): Promise<boolean> {
  if (!obraId) return false;
  return adminOuGestorDaObra(obraId);
}

async function podePorRpc(rpc: string, obraId?: string | null): Promise<boolean> {
  const obra = obraId ?? (await getActiveObraId());
  if (!obra) return false;
  return lerPodePorRpc(rpc, obra);
}

/** Uma ida por função e obra, por pedido (`cache()` do React, nunca entre pedidos). Erro nega. */
const lerPodePorRpc = cache(async (rpc: string, obra: string): Promise<boolean> => {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc(rpc, { p_obra: obra });
  if (error) {
    logger.warn({ err: error }, `[auth.${rpc}]`);
    return false;
  }
  return Boolean(data);
});

/**
 * T-250 (DECISÃO-73): fiscal da usina — abre/fecha lote, registra saída,
 * cadastra caminhão e empreiteira rápida. Admin, gestor ou `fiscal_usina` da
 * obra. Espelha `pode_fiscalizar_usina` (migration 0127).
 */
export async function podeFiscalizarUsina(obraId?: string | null): Promise<boolean> {
  return podePorRpc("pode_fiscalizar_usina", obraId);
}

/**
 * Quem abre `/lotes` (lista e detalhe): quem vê relatórios ou o fiscal da usina. O apontador fica de fora.
 * A guarda da rota, o atalho "Novo lote" da tela inicial e o botão "Ver lote" de `/campo` usam esta função.
 */
export async function podeVerLotes(obraId?: string | null): Promise<boolean> {
  return (await podeVerRelatorios(obraId)) || (await podeFiscalizarUsina(obraId));
}

async function podePorUsina(rpc: string, usinaId: string): Promise<boolean> {
  if (!usinaId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc(rpc, { p_usina: usinaId });
  if (error) {
    logger.warn({ err: error }, `[auth.${rpc}]`);
    return false;
  }
  return Boolean(data);
}

/**
 * T-250 fatia 3 (DECISÃO-76): abrir e fechar lote da usina — admin do cliente ou
 * fiscal/gestor de alguma obra atendida pela usina. Espelha `pode_abrir_lote(usina)`
 * (migration 0136); botão e action usam esta função. Erro na RPC nega.
 */
export async function podeAbrirLote(usinaId: string): Promise<boolean> {
  return podePorUsina("pode_abrir_lote", usinaId);
}

/**
 * T-250 fatia 3 (DECISÃO-73): reabrir lote fechado — admin do cliente ou gestor de
 * obra atendida pela usina. Espelha `pode_reabrir_lote(usina)` (migration 0136).
 */
export async function podeReabrirLote(usinaId: string): Promise<boolean> {
  return podePorUsina("pode_reabrir_lote", usinaId);
}

/**
 * T-250 fatia 4a (DECISÃO-78): registrar, cancelar e indicar destino de carga retida —
 * fiscal da usina, gestor ou admin. Espelha `pode_registrar_saida(usina)` (migration 0138).
 */
export async function podeRegistrarSaida(usinaId: string): Promise<boolean> {
  return podePorUsina("pode_registrar_saida", usinaId);
}

/**
 * T-250 fatia 4a (DECISÃO-78): encerrar a retenção da carga — gestor ou admin.
 * Espelha `pode_encerrar_retencao(usina)` (migration 0138).
 */
export async function podeEncerrarRetencao(usinaId: string): Promise<boolean> {
  return podePorUsina("pode_encerrar_retencao", usinaId);
}

/** Conta de ligante (0249): confirmar chegada — gestor, operador ou fiscal da usina. Espelha `pode_receber_ligante(usina)`. */
export async function podeReceberLigante(usinaId: string): Promise<boolean> {
  return podePorUsina("pode_receber_ligante", usinaId);
}

/** Conta de ligante (0249): pedido, correção, cancelamento, encerramento e mínimo — gestor ou admin. Espelha `pode_gerir_ligante(usina)`. */
export async function podeGerirLigante(usinaId: string): Promise<boolean> {
  return podePorUsina("pode_gerir_ligante", usinaId);
}

/**
 * Conta de ligante (0249): marcar caminhão a caminho — o gestor da usina ou quem escreve em alguma obra
 * atendida por ela (operador). O fiscal da usina não marca. Espelha o que `ligante_entrega_despachar` aceita.
 */
export async function podeMarcarLigante(usinaId: string): Promise<boolean> {
  if (!usinaId) return false;
  if (await podeGerirLigante(usinaId)) return true;
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("usina_obra").select("obra_id").eq("usina_id", usinaId);
  if (error) {
    logger.warn({ err: error }, "[auth.podeMarcarLigante]");
    return false;
  }
  for (const o of (data ?? []) as { obra_id: string }[]) if (await lerPodeEscrever(o.obra_id)) return true;
  return false;
}

/** Quem abre `/ligantes`: a mesma regra de `/lotes` (a leitura da conta no banco confere o resto). */
export async function podeVerLigantes(obraId?: string | null): Promise<boolean> {
  return podeVerLotes(obraId);
}

/**
 * T-272 F3 (DECISÃO-112, revê a 108): aprovar projeto de dosagem — só o admin do cliente; o gestor
 * prepara e pede. Espelha `pode_aprovar_dosagem()` (migration 0161; o isolamento entre clientes vem
 * da RLS da dosagem); botão e action usam esta função. Erro na RPC nega.
 */
export async function podeAprovarDosagem(): Promise<boolean> {
  return podeNoCliente("pode_aprovar_dosagem");
}

/** Cadastrar e editar equipamento: a função da política `equipamento_write` (administrador do cliente ou gestor de alguma concessão). */
export async function podeGerirEquipamento(): Promise<boolean> {
  return podeNoCliente("fn_equipamento_gestor");
}

/** Cadastrar e editar laboratório: a função da política `laboratorio_write` (administrador do cliente ou gestor de alguma concessão). */
export async function podeGerirLaboratorio(): Promise<boolean> {
  return podeNoCliente("fn_laboratorio_gestor");
}

/** Cadastrar e editar jazida, liberar etapa e registrar análise: só o administrador do cliente (`jazida_write`, `jazida_analise_write`). */
export async function podeGerirJazida(): Promise<boolean> {
  return podeNoCliente("is_tenant_admin");
}

/**
 * Quem cancela fresagem, transferência, pilha e densidade: administrador do cliente, gestor da obra ou quem lançou, se
 * ainda escreve na obra. Espelha `cancelar_registro` (0265). Recebe o autor do registro; jazida usa `podeGerirJazida`.
 */
export async function quemCancela(obraId: string): Promise<(criadoPor: string | null) => boolean> {
  const [user, supabase, escreve] = await Promise.all([requireUser(), createServerClient(), podeEscrever(obraId)]);
  const { is_tenant_admin, is_gestor_obra } = await resolveUserContext(supabase, user.id, obraId);
  return (criadoPor) => is_tenant_admin || is_gestor_obra || (escreve && criadoPor === user.id);
}

/** Regra que vale no cliente inteiro, sem obra. Erro na leitura nega. */
async function podeNoCliente(rpc: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc(rpc);
  if (error) {
    logger.warn({ err: error }, `[auth.${rpc}]`);
    return false;
  }
  return Boolean(data);
}

/**
 * T-250 fatia 5 (DECISÃO-83): resolver a pendência de conferência da saída feita sem internet
 * (aceitar com justificativa ou cancelar) — gestor ou admin. Espelha `pode_resolver_conferencia(usina)`
 * (migration 0141); botão e action usam esta função.
 */
export async function podeResolverConferencia(usinaId: string): Promise<boolean> {
  return podePorUsina("pode_resolver_conferencia", usinaId);
}

/**
 * T-250 (DECISÃO-79, LGPD): ver o motorista do caminhão — fiscal da usina, gestor,
 * admin e operador (de obra atendida por usina). Espelha `pode_ver_motorista()`
 * (migration 0138); a RLS de `caminhao_motorista` aplica a mesma regra.
 */
export async function podeVerMotorista(): Promise<boolean> {
  return podeNoCliente("pode_ver_motorista");
}

/**
 * T-250 (DECISÃO-73): apontador — registra a descarga. Admin, gestor ou
 * `apontador` da obra. Espelha `pode_apontar` (migration 0127).
 */
export async function podeApontar(obraId?: string | null): Promise<boolean> {
  return podePorRpc("pode_apontar", obraId);
}

/**
 * 0204 (decisão do dono, fatias 5 e 6): gerir a aplicação — cadastrar à mão (trecho + aplicação CBUQ), reabrir aplicação
 * fechada e decidir cadastro pendente. Só o administrador do cliente e o owner/admin/gestor da obra. Espelha
 * `pode_gerir_aplicacao` (migration 0204, = `pode_conferir_descarga`); botão, tela e action usam esta função.
 * Apontador, fiscal e operador não cadastram direto: o que enviam vira pendência do gestor. Erro na RPC nega.
 */
export async function podeGerirAplicacao(obraId?: string | null): Promise<boolean> {
  return podePorRpc("pode_gerir_aplicacao", obraId);
}

/**
 * 0204 (P6): fechar UMA aplicação — quem a abriu (apontador ou fiscal da usina), o gestor e o administrador do cliente.
 * Espelha `pode_fechar_aplicacao(aplicação)`; o botão "Fechar" e `fecharAplicacaoAction` usam esta função. Sem id ou com
 * erro na RPC, nega.
 */
export async function podeFecharAplicacao(aplicacaoId?: string | null): Promise<boolean> {
  if (!aplicacaoId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_fechar_aplicacao", { p_aplicacao: aplicacaoId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeFecharAplicacao]");
    return false;
  }
  return Boolean(data);
}

/** Frase do painel de fotos (e da action) quando a pessoa não pode anexar à aplicação (0189). */
export const SO_QUEM_REGISTROU_FOTOS =
  "As fotos desta aplicação são anexadas por quem a registrou, pelo gestor ou pelo operador.";

/**
 * 0189 (decisão do dono): anexar foto de campo a UMA aplicação — quem escreve na obra (administrador do cliente, owner,
 * admin, gestor, operador) em qualquer aplicação; apontador e fiscal da usina só nas que eles mesmos registraram.
 * Espelha `pode_anexar_foto_aplicacao(aplicação)`; o painel de fotos e `anexarFotoAction` usam esta função. Só anexar:
 * apagar e alterar foto seguem de quem escreve na obra. Sem id ou com erro na RPC, nega.
 */
export async function podeAnexarFotoAplicacao(aplicacaoId?: string | null): Promise<boolean> {
  if (!aplicacaoId) return false;
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_anexar_foto_aplicacao", { p_aplicacao: aplicacaoId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeAnexarFotoAplicacao]");
    return false;
  }
  return Boolean(data);
}

/**
 * T-250 fatia 6 (DECISÃO-90): conferir a descarga — encerrar a recusa na pista, resolver a pendência de
 * conferência (offline) e cancelar descarga — gestor da obra ou admin. Espelha `pode_conferir_descarga`
 * (migration 0143); botão e action usam esta função.
 */
export async function podeConferirDescarga(obraId?: string | null): Promise<boolean> {
  return podePorRpc("pode_conferir_descarga", obraId);
}

/**
 * T-250 fatia 2 (DECISÃO-68/73): cadastrar caminhão do cliente e empreiteira
 * rápida. Admin do cliente ou owner/admin/gestor/fiscal_usina em algum projeto
 * do cliente (sem obra: o caminhão é do cliente). Espelha
 * `pode_cadastrar_caminhao()` (migration 0130); nega em erro da RPC.
 */
export async function podeCadastrarCaminhao(): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_cadastrar_caminhao");
  if (error) {
    logger.warn({ err: error }, "[auth.podeCadastrarCaminhao]");
    return false;
  }
  return Boolean(data);
}

/**
 * T-218 f1 (D30): quem move a NC de etapa — responsável, gestor da obra ou
 * admin. Espelha `pode_mover_nc` (migration 0115); o trigger repete a regra.
 */
export async function podeMoverNc(tarefaId: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_mover_nc", { p_tarefa: tarefaId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeMoverNc]");
    return false;
  }
  return Boolean(data);
}

/**
 * T-218 f1: encerrar NC, pedir ou confirmar cancelamento — só gestor da obra ou admin.
 * Espelha `pode_gerir_nc` (migration 0115). Desde a 0230 o cancelamento pede segunda pessoa:
 * quem pediu não confirma (regra em `estadoPedidoParaUsuario` e no banco).
 */
export async function podeGerirNc(obraId: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_gerir_nc", { p_obra: obraId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeGerirNc]");
    return false;
  }
  return Boolean(data);
}

/**
 * 0242: contestar NC ou pedir a reabertura — quem acompanha a obra sem escrever nela (papel leitor).
 * Espelha `pode_contestar_nc`; quem responde é `podeGerirNc`.
 */
export async function podeContestarNc(obraId: string): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("pode_contestar_nc", { p_obra: obraId });
  if (error) {
    logger.warn({ err: error }, "[auth.podeContestarNc]");
    return false;
  }
  return Boolean(data);
}
