import "server-only";
import { redirect } from "next/navigation";
import { createServerClient } from "@/lib/supabase-server";
import type { QueryClient } from "@/lib/db/types";
import { createAdminClient } from "@/lib/supabase-admin";
import { estadosDeAuth as estadosDoNeonAuth } from "@/lib/neon/usuarios";
import { requireUser } from "@/lib/auth";
import { getPlatformContexto } from "@/lib/platform/queries";
import { logger } from "@/lib/logger";
import type { TrechoCadastroRow } from "@/lib/trecho/schema";
import {
  AUDITORIA_POR_PAGINA,
  AUTOR_EXTERNO,
  type AdminContext,
  type AuditoriaFiltro,
  type AuditoriaRow,
  type EtapaObraRow,
  type LoteConcessaoRow,
  type LoteOpcao,
  type ObraRow,
  type ProjetoRow,
  type TenantRow,
  type UsuarioRow,
  type UserRole,
} from "./schema";

/**
 * T-88 (T-76) — leitura da área administrativa.
 *
 * Regra de qual client usar, que é o ponto sensível deste módulo:
 *
 *   - `createServerClient()` (RLS ligada) para TUDO que é escopado ao tenant
 *     corrente — usuários, projetos, auditoria. A RLS já entrega só as linhas
 *     certas, inclusive durante impersonação de superadmin, então filtrar por
 *     `tenant_id` na query seria redundante e criaria uma segunda fonte de
 *     verdade sobre "qual é o meu tenant".
 *   - `createAdminClient()` (service_role, bypassa RLS) SÓ para o que é
 *     genuinamente cross-tenant: a lista de concessões do superadmin e a
 *     leitura do GoTrue (estado de bloqueio, último acesso), que não existe
 *     em tabela do schema `public`.
 *
 * Toda função que usa o admin client confirma `is_platform_admin()` antes.
 */

// ---------------------------------------------------------------------------
// Contexto
// ---------------------------------------------------------------------------

/**
 * Quem é o usuário, em que tenant ele está, e com que poderes.
 *
 * Uma chamada só, no layout de `(admin)` — as páginas filhas recebem o
 * contexto por prop em vez de repetir a consulta.
 */
export async function getAdminContext(): Promise<AdminContext | null> {
  const user = await requireUser();
  const supabase = await createServerClient();

  // T-209 (SPECS §Master-Admin F1): com o cliente assumido a RLS esconde a
  // linha `app_user` do Master Admin, então origem e papel vêm de
  // `platform_contexto()` / `is_tenant_admin()` (que vale para o Master dentro
  // do cliente assumido), não da linha própria.
  const [pc, { data: isTenantAdminRpc }, { data: tenant }] = await Promise.all([
    getPlatformContexto(),
    supabase.rpc("is_tenant_admin"),
    // RLS restringe a linha ao tenant corrente (o impersonado, se houver).
    supabase.from("tenant").select("id, nome, slug, logo_url, logo_branca_url, cor_acento").maybeSingle(),
  ]);

  const isPlatformAdmin = Boolean(pc?.isPlatformAdmin);
  const isTenantAdmin = Boolean(isTenantAdminRpc);
  const tenantEfetivoId = (tenant?.id as string | undefined) ?? null;
  const impersonandoDe: AdminContext["impersonandoDe"] = pc?.assumindo ? pc.origem : null;

  return {
    userId: user.id,
    email: user.email ?? null,
    tenantId: tenantEfetivoId,
    tenantNome: (tenant?.nome as string | undefined) ?? null,
    tenantSlug: (tenant?.slug as string | undefined) ?? null,
    tenantLogoUrl: (tenant?.logo_url as string | null | undefined) ?? null,
    tenantLogoBrancaUrl: (tenant?.logo_branca_url as string | null | undefined) ?? null,
    tenantCor: (tenant?.cor_acento as string | undefined) ?? null,
    isTenantAdmin,
    isPlatformAdmin,
    impersonandoDe,
  };
}

/**
 * Guard de `(admin)/layout.tsx` — exige tenant-admin OU platform-admin.
 *
 * `requireUser()` já redireciona para `/login` se não autenticado. Além
 * disso, quem não é admin de nada é mandado para `/home`: `/admin` some do
 * mapa em vez de mostrar um "sem permissão" que ensina que a rota existe.
 */
export async function requireAdmin(): Promise<AdminContext> {
  const ctx = await getAdminContext();
  if (!ctx || !(ctx.isTenantAdmin || ctx.isPlatformAdmin)) {
    redirect("/home");
  }
  return ctx;
}

// ---------------------------------------------------------------------------
// Tenants — cross-tenant, só superadmin
// ---------------------------------------------------------------------------

/**
 * Todas as concessões da plataforma, com contagem de usuários e projetos.
 *
 * Devolve `[]` para quem não é superadmin — a UI nem renderiza a seção, mas
 * a função não confia nisso e checa por conta própria.
 */
export async function listTenants(): Promise<TenantRow[]> {
  const supabase = await createServerClient();
  const { data: isPlatform } = await supabase.rpc("is_platform_admin");
  if (!isPlatform) return [];

  const admin = createAdminClient();
  const [{ data: tenants, error }, { data: usuarios }, { data: projetos }] =
    await Promise.all([
      admin
        .from("tenant")
        .select("id, nome, slug, cnpj, status, max_versoes_restauraveis, logo_url, logo_branca_url, cor_acento, endereco, municipio, uf, cep, politica_qualidade_nome, politica_qualidade_codigo, criado_em")
        .order("nome"),
      // Conta cancelada não conta (SPECS-Pavicycle.studio.md §Conta-Cancelamento §4).
      admin.from("app_user").select("tenant_id").is("cancelada_em", null),
      admin.from("projeto").select("tenant_id"),
    ]);

  if (error || !tenants) {
    logger.warn({ err: error }, "[admin.listTenants]");
    return [];
  }

  // Contagem em memória: são dezenas de tenants, não milhares — uma view
  // agregada seria schema novo para resolver um problema que não existe.
  const contar = (linhas: { tenant_id: string }[] | null, id: string) =>
    (linhas ?? []).filter((l) => l.tenant_id === id).length;

  return tenants.map((t: Record<string, unknown>) => ({
    ...(t as unknown as Omit<TenantRow, "usuarios" | "projetos">),
    usuarios: contar(usuarios as { tenant_id: string }[] | null, t.id as string),
    projetos: contar(projetos as { tenant_id: string }[] | null, t.id as string),
  }));
}

export async function getTenantById(id: string): Promise<TenantRow | null> {
  const supabase = await createServerClient();
  const { data: isPlatform } = await supabase.rpc("is_platform_admin");

  // Superadmin alcança qualquer tenant; admin de tenant só o próprio, e nesse
  // caso a RLS do client normal já é a trava.
  const client: QueryClient = isPlatform ? createAdminClient() : supabase;
  const { data, error } = await client
    .from("tenant")
    .select("id, nome, slug, cnpj, status, max_versoes_restauraveis, logo_url, logo_branca_url, cor_acento, endereco, municipio, uf, cep, politica_qualidade_nome, politica_qualidade_codigo, criado_em")
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.getTenantById]");
    return null;
  }
  return { ...(data as unknown as TenantRow), usuarios: 0, projetos: 0 };
}

/**
 * Prazo do cliente em dias corridos. Leitura à parte de `getTenantById` de propósito: se o aplicativo novo roda
 * antes da migration, só este campo some (`undefined`) e a tela segue. Quem chama já conferiu a permissão.
 */
async function lerPrazoDoCliente(tenantId: string, coluna: string): Promise<number | undefined> {
  const { data, error } = await createAdminClient().from("tenant").select(coluna).eq("id", tenantId).maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error, coluna }, "[admin.lerPrazoDoCliente]");
    return undefined;
  }
  const dias = (data as unknown as Record<string, unknown>)[coluna];
  return typeof dias === "number" ? dias : undefined;
}

/** 0230: prazo da NC aberta por ficha reprovada. */
export const getPrazoNcAutomatica = async (tenantId: string) => lerPrazoDoCliente(tenantId, "prazo_nc_automatica_dias");
/** 0242: prazo para responder contestação ou pedido de reabertura de NC. */
export const getPrazoContestacao = async (tenantId: string) => lerPrazoDoCliente(tenantId, "prazo_resposta_contestacao_dias");

// ---------------------------------------------------------------------------
// Obras (Task usuário 2026-08-22 #2/#5) — escopo do tenant corrente (RLS).
// Não existia CRUD algum antes — `obra` só era populada por seed manual.
// ---------------------------------------------------------------------------

/**
 * Select e mapeamento de `obra` compartilhados por `listObras` e
 * `getObraById` (antes duplicados byte a byte nos dois).
 *
 * T-166 — o embed do lote usa o NOME DA TABELA (`lote_concessao`), não a
 * coluna (`lote_concessao_id`): desde a mig 0081 a FK é composta
 * (lote_concessao_id, projeto_id), e a dica por coluna devolve PGRST200
 * ("could not find a relationship") — verificado contra o PostgREST local.
 * Espelhar o `projeto:projeto_id(nome)` ao lado, que é FK simples, quebraria
 * a listagem de obras em produção com os testes mocados passando verdes.
 */
const OBRA_SELECT =
  "id, nome, codigo, status, criado_em, projeto_id, latitude, longitude, lote_concessao_id, nome_automatico, nome_base, tipo_catalogo, lado_pista_nova, contrato, tipo_detalhe, projeto:projeto_id(nome), lote:lote_concessao(codigo)";

function mapObraRow(o: unknown): ObraRow {
  const row = o as ObraRow & {
    projeto: { nome: string } | null;
    lote: { codigo: string } | null;
    obra_faixa?: { id: string }[];
  };
  return {
    id: row.id,
    nome: row.nome,
    codigo: row.codigo,
    status: row.status,
    criado_em: row.criado_em,
    projeto_id: row.projeto_id,
    projeto_nome: row.projeto?.nome ?? "—",
    latitude: row.latitude,
    longitude: row.longitude,
    lote_concessao_id: row.lote_concessao_id ?? null,
    lote_codigo: row.lote?.codigo ?? null,
    nome_automatico: row.nome_automatico ?? false,
    nome_base: row.nome_base ?? null,
    tipo_catalogo: row.tipo_catalogo ?? null,
    lado_pista_nova: row.lado_pista_nova ?? null,
    contrato: row.contrato ?? null,
    tipo_detalhe: row.tipo_detalhe ?? null,
    ...(row.obra_faixa ? { tem_faixa: row.obra_faixa.length > 0 } : {}),
  };
}

export async function listObras(): Promise<ObraRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("obra").select(OBRA_SELECT).order("nome");

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.listObras]");
    return [];
  }

  return data.map(mapObraRow);
}

export async function getObraById(id: string): Promise<ObraRow | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("obra")
    .select(`${OBRA_SELECT}, obra_faixa(id)`)
    .eq("id", id)
    .maybeSingle();

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.getObraById]");
    return null;
  }
  return mapObraRow(data);
}

/** T-166 — opções do seletor de Lote, com `projeto_id` para filtrar pela concessão. */
export async function listLotesOptions(): Promise<LoteOpcao[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lote_concessao")
    .select("id, projeto_id, codigo, descricao")
    .order("codigo");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.listLotesOptions]");
    return [];
  }
  return data as unknown as LoteOpcao[];
}

/** Trechos cadastrados na obra (funil Control) — mais recente primeiro. */
export async function listTrechosByObra(obraId: string): Promise<TrechoCadastroRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("trecho")
    .select("id, tipo, rodovia, km_inicial, km_final, sentido, pista, faixa, criado_em")
    .eq("obra_id", obraId)
    .order("criado_em", { ascending: false });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.listTrechosByObra]");
    return [];
  }
  return data as unknown as TrechoCadastroRow[];
}

/** Catálogo de etapas da obra (funil Control), ordenado por `ordem`. */
export async function listEtapasByObra(obraId: string): Promise<EtapaObraRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("etapa_obra")
    .select("id, nome, ordem, ativo, criado_em")
    .eq("obra_id", obraId)
    .order("ordem", { ascending: true });

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.listEtapasByObra]");
    return [];
  }
  return data as unknown as EtapaObraRow[];
}

/** Opções de concessão pro `<select>` do form de obra. */
export async function listProjetosOptions(): Promise<{ id: string; nome: string }[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("projeto").select("id, nome").order("nome");
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.listProjetosOptions]");
    return [];
  }
  return data as unknown as { id: string; nome: string }[];
}

// ---------------------------------------------------------------------------
// Projetos — escopo do tenant corrente (RLS)
// ---------------------------------------------------------------------------

export async function listProjetos(): Promise<ProjetoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("projeto")
    .select(
      "id, nome, codigo, status, rodovias, criado_em, logo_url, projeto_membership(count), obra(count)"
    )
    .order("nome");

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.listProjetos]");
    return [];
  }

  return data.map((p) => {
    const row = p as unknown as ProjetoRow & {
      projeto_membership?: { count: number }[];
      obra?: { count: number }[];
    };
    return {
      id: row.id,
      nome: row.nome,
      codigo: row.codigo,
      status: row.status,
      rodovias: row.rodovias ?? [],
      criado_em: row.criado_em,
      membros: row.projeto_membership?.[0]?.count ?? 0,
      obras: row.obra?.[0]?.count ?? 0,
      logo_url: row.logo_url ?? null,
    };
  });
}

// ---------------------------------------------------------------------------
// Lotes de concessão (T-166) — escopo do tenant corrente (RLS)
// ---------------------------------------------------------------------------

export async function listLotesConcessao(): Promise<LoteConcessaoRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("lote_concessao")
    .select("id, projeto_id, codigo, descricao, criado_em, projeto(nome), obra(count)")
    .order("codigo");

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.listLotesConcessao]");
    return [];
  }

  return data.map((l) => {
    const row = l as unknown as {
      id: string;
      projeto_id: string;
      codigo: string;
      descricao: string;
      criado_em: string;
      projeto?: { nome: string } | null;
      obra?: { count: number }[];
    };
    return {
      id: row.id,
      projeto_id: row.projeto_id,
      projeto_nome: row.projeto?.nome ?? "—",
      codigo: row.codigo,
      descricao: row.descricao,
      obras: row.obra?.[0]?.count ?? 0,
      criado_em: row.criado_em,
    };
  });
}

// ---------------------------------------------------------------------------
// Usuários — escopo do tenant corrente (RLS) + estado do GoTrue
// ---------------------------------------------------------------------------

export async function listUsuarios(): Promise<UsuarioRow[]> {
  const supabase = await createServerClient();

  // `app_user_select` (0000) já limita ao tenant corrente. Conta cancelada
  // não aparece (SPECS-Pavicycle.studio.md §Conta-Cancelamento §4).
  const { data, error } = await supabase
    .from("app_user")
    .select(
      "id, nome, email, is_tenant_admin, criado_em, projeto_membership(projeto_id, role, laboratorio_id, projeto(nome))"
    )
    .is("cancelada_em", null)
    .order("nome");

  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.listUsuarios]");
    return [];
  }

  const estados = await estadosDeAuth(data.map((u) => u.id as string));

  return data.map((u) => {
    const row = u as unknown as {
      id: string;
      nome: string | null;
      email: string | null;
      is_tenant_admin: boolean;
      criado_em: string;
      projeto_membership?: {
        projeto_id: string;
        role: UserRole;
        laboratorio_id: string | null;
        projeto: { nome: string } | { nome: string }[] | null;
      }[];
    };
    const estado = estados.get(row.id);
    return {
      id: row.id,
      nome: row.nome,
      email: row.email,
      is_tenant_admin: row.is_tenant_admin,
      criado_em: row.criado_em,
      bloqueado: estado?.bloqueado ?? false,
      ultimo_acesso: estado?.ultimoAcesso ?? null,
      convite_pendente: estado?.convitePendente ?? false,
      convite_enviado_em: estado?.conviteEnviadoEm ?? null,
      memberships: (row.projeto_membership ?? []).map((m) => {
        const proj = Array.isArray(m.projeto) ? m.projeto[0] : m.projeto;
        return {
          projeto_id: m.projeto_id,
          projeto_nome: proj?.nome ?? "—",
          role: m.role,
          laboratorio_id: m.laboratorio_id,
        };
      }),
    };
  });
}

interface EstadoAuth {
  bloqueado: boolean;
  ultimoAcesso: string | null;
  convitePendente: boolean;
  conviteEnviadoEm: string | null;
}

/**
 * Bloqueio, último acesso e convite pendente vivem no Neon Auth
 * (`neon_auth.*`, lidos por SQL em `lib/neon/usuarios`). Falha aqui degrada em
 * vez de derrubar a listagem: sem o estado do Auth a tela ainda mostra nome,
 * papel e memberships, que é a maior parte do valor.
 */
async function estadosDeAuth(ids: string[]): Promise<Map<string, EstadoAuth>> {
  try {
    return await estadosDoNeonAuth(ids);
  } catch (err) {
    logger.warn({ err }, "[admin.estadosDeAuth] Neon Auth indisponível");
    return new Map();
  }
}

export async function getUsuarioById(id: string): Promise<UsuarioRow | null> {
  const usuarios = await listUsuarios();
  return usuarios.find((u) => u.id === id) ?? null;
}

// ---------------------------------------------------------------------------
// Auditoria — escopo do tenant corrente (RLS), + linhas de plataforma (T-77)
// ---------------------------------------------------------------------------

export async function listAuditoria(
  filtro: AuditoriaFiltro
): Promise<{ linhas: AuditoriaRow[]; total: number }> {
  const supabase = await createServerClient();

  const de = (filtro.pagina - 1) * filtro.porPagina;
  const ate = de + filtro.porPagina - 1;

  let q = supabase
    .from("auditoria")
    .select("id, ts, acao, entidade_tipo, entidade_id, user_id, antes, depois", {
      count: "exact",
    })
    .order("ts", { ascending: false })
    .range(de, ate);

  if (filtro.entidade) q = q.eq("entidade_tipo", filtro.entidade);
  if (filtro.acao) q = q.eq("acao", filtro.acao);
  if (filtro.userId) q = q.eq("user_id", filtro.userId);
  if (filtro.desde) q = q.gte("ts", filtro.desde);
  if (filtro.ate) q = q.lte("ts", filtro.ate);

  const { data, error, count } = await q;
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[admin.listAuditoria]");
    return { linhas: [], total: 0 };
  }

  // Nome do autor: `auditoria.user_id` é um `auth.uid()` solto, sem FK para
  // `app_user` (a tabela é genérica e precisa aceitar autor de outro tenant
  // ou service_role). Resolver por join no PostgREST não é possível; um
  // lookup em bloco dos ids da página resolve sem N+1.
  const ids = [...new Set(data.map((l) => l.user_id).filter(Boolean))];
  const autores = new Map<string, string>();
  // T-209: autor sem correspondência em `app_user` vira "Suporte VDC" — só vale
  // se a busca deu certo; num erro, atribuir tudo ao Suporte seria mentir na trilha.
  let buscaDeAutoresOk = true;
  if (ids.length > 0) {
    const { data: users, error: autoresErr } = await supabase
      .from("app_user")
      .select("id, nome, email")
      .in("id", ids as string[]);
    if (autoresErr) {
      buscaDeAutoresOk = false;
      logger.warn({ err: autoresErr }, "[admin.listAuditoria] autores");
    }
    for (const u of users ?? []) {
      autores.set(u.id as string, (u.nome as string) ?? (u.email as string));
    }
  }

  return {
    linhas: data.map((l) => ({
      ...(l as unknown as Omit<AuditoriaRow, "autor_nome">),
      autor_nome: l.user_id
        ? autores.get(l.user_id as string) ?? (buscaDeAutoresOk ? AUTOR_EXTERNO : null)
        : null,
    })),
    total: count ?? 0,
  };
}

/** Tipos de entidade presentes na trilha — alimenta o filtro sem hardcode. */
export async function listEntidadesAuditadas(): Promise<string[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("auditoria")
    .select("entidade_tipo")
    .order("entidade_tipo")
    .limit(1000);
  if (error || !data) return [];
  return [...new Set(data.map((l) => l.entidade_tipo as string))].sort();
}

/** Usuários do cliente para o filtro "usuário" da trilha (RLS limita ao tenant). */
export async function listAutoresAuditoria(): Promise<{ id: string; nome: string }[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("app_user").select("id, nome, email").order("nome").limit(1000);
  if (error || !data) return [];
  return data.map((u) => ({ id: u.id as string, nome: ((u.nome as string) || (u.email as string)) ?? "(sem nome)" }));
}

export { AUDITORIA_POR_PAGINA };
