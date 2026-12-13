import { createServerClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { getAssuncaoId } from "./cliente_cookie";
import type { AssuncaoLinha } from "./schema";

/**
 * T-75 — Platform admin: leitura server-side.
 *
 * `is_platform_admin()` é chamável via RPC normal (functions ganham EXECUTE
 * pra `authenticated` por default do Postgres) — não precisa de admin client.
 */
export interface PlatformContexto {
  isPlatformAdmin: boolean;
  usuarioNome: string | null;
  origem: { id: string; nome: string };
  ativo: { id: string; nome: string };
  assumindo: boolean;
  ultimoId: string | null;
}

/**
 * T-209 — origem, cliente ativo e último cliente do usuário logado.
 * Substitui a leitura da linha própria em `app_user`, que a RLS esconde
 * enquanto o Master Admin assume outro cliente (SPECS §Master-Admin F1).
 */
export async function getPlatformContexto(): Promise<PlatformContexto | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("platform_contexto");
  const l = Array.isArray(data) ? data[0] : data;
  if (error || !l) return null;
  return {
    isPlatformAdmin: Boolean(l.is_platform_admin),
    usuarioNome: (l.usuario_nome as string | null) ?? null,
    origem: { id: l.origem_id as string, nome: l.origem_nome as string },
    ativo: { id: l.ativo_id as string, nome: l.ativo_nome as string },
    assumindo: Boolean(l.assumindo),
    ultimoId: (l.ultimo_id as string | null) ?? null,
  };
}

export async function isPlatformAdmin(): Promise<boolean> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("is_platform_admin");
  if (error) return false;
  return Boolean(data);
}

export interface ClienteOpcao {
  id: string;
  nome: string;
}

/**
 * T-209 — clientes ativos que o Master Admin pode assumir (seletor e tela de
 * escolha). `[]` para quem não é Master: a função não confia na UI e checa
 * por conta própria antes de ler cross-tenant com o admin client.
 */
export async function listClientesAtivos(): Promise<ClienteOpcao[]> {
  const supabase = await createServerClient();
  const { data: ehMaster } = await supabase.rpc("is_platform_admin");
  if (!ehMaster) return [];
  const { data } = await createAdminClient()
    .from("tenant")
    .select("id, nome")
    .eq("status", "ativo")
    .order("nome");
  const linhas = (data ?? []) as { id: string; nome: string }[];
  return linhas.map((t) => ({ id: t.id, nome: t.nome }));
}

export interface ClienteComMarca extends ClienteOpcao {
  logoUrl: string | null;
  concessoes: { id: string; nome: string; logoUrl: string | null }[];
}

/**
 * T-216 — clientes ativos com logo e concessões, só para a tela `/clientes`
 * (§Home-Obras §16.2). Mesma guarda de `listClientesAtivos`: quem não é Master
 * recebe `[]` antes de qualquer leitura cross-tenant. Concessão de cliente
 * inativo não sai: o agrupamento parte dos clientes ativos.
 */
export async function listClientesComMarca(): Promise<ClienteComMarca[]> {
  const supabase = await createServerClient();
  const { data: ehMaster } = await supabase.rpc("is_platform_admin");
  if (!ehMaster) return [];
  const admin = createAdminClient();
  const [tenants, projetos] = await Promise.all([
    admin.from("tenant").select("id, nome, logo_url").eq("status", "ativo").order("nome"),
    admin.from("projeto").select("id, nome, logo_url, tenant_id").is("excluido_em", null).order("nome"),
  ]);
  const linhasT = (tenants.data ?? []) as { id: string; nome: string; logo_url: string | null }[];
  const linhasP = (projetos.data ?? []) as { id: string; nome: string; logo_url: string | null; tenant_id: string }[];
  return linhasT.map((t) => ({
    id: t.id,
    nome: t.nome,
    logoUrl: t.logo_url ?? null,
    concessoes: linhasP
      .filter((p) => p.tenant_id === t.id)
      .map((p) => ({ id: p.id, nome: p.nome, logoUrl: p.logo_url ?? null })),
  }));
}

export interface MasterAdminRow {
  id: string;
  nome: string;
  email: string;
  criadoEm: string;
}

export interface UsuarioElegivel {
  id: string;
  nome: string;
  email: string;
}

/** T-209 — Master Admins atuais. `[]` para quem não é Master (a RPC checa no SQL). */
export async function listMasterAdmins(): Promise<MasterAdminRow[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("platform_admin_listar");
  if (error || !Array.isArray(data)) return [];
  return data.map((l: { id: string; nome: string; email: string; criado_em: string }) => ({
    id: l.id,
    nome: l.nome,
    email: l.email,
    criadoEm: l.criado_em,
  }));
}

/** T-209 — usuários ativos do cliente de origem que ainda não são Master. */
export async function listElegiveisMaster(): Promise<UsuarioElegivel[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.rpc("platform_admin_elegiveis");
  if (error || !Array.isArray(data)) return [];
  return data.map((l: { id: string; nome: string; email: string }) => ({
    id: l.id,
    nome: l.nome,
    email: l.email,
  }));
}

/**
 * T-262 — trilha de assunção (`platform_assuncao`). A RLS decide: Master vê
 * todas; admin do cliente vê só as do cliente corrente; os demais, nenhuma.
 * `tenantId` filtra um cliente (a auditoria do cliente passa o ativo). O nome do
 * cliente vem do admin client só quando quem lê é Master.
 */
export async function listAssuncoes(opts: { tenantId?: string; limite?: number } = {}): Promise<AssuncaoLinha[]> {
  const supabase = await createServerClient();
  let q = supabase
    .from("platform_assuncao")
    .select("id, master_nome, tenant_id, motivo_tipo, motivo_texto, inicio, ultimo_acesso, fim, fim_tipo")
    .order("inicio", { ascending: false })
    .limit(opts.limite ?? 100);
  if (opts.tenantId) q = q.eq("tenant_id", opts.tenantId);
  const { data, error } = await q;
  if (error || !Array.isArray(data)) return [];

  const { data: ehMaster } = await supabase.rpc("is_platform_admin");
  const nomes = new Map<string, string>();
  if (ehMaster && data.length > 0) {
    const ids = [...new Set(data.map((l: { tenant_id: string }) => l.tenant_id))];
    const { data: ts } = await createAdminClient().from("tenant").select("id, nome").in("id", ids);
    for (const t of (ts ?? []) as { id: string; nome: string }[]) nomes.set(t.id, t.nome);
  }
  return data.map((l: Record<string, unknown>) => ({
    id: l.id as string,
    masterNome: l.master_nome as string,
    tenantId: l.tenant_id as string,
    tenantNome: nomes.get(l.tenant_id as string) ?? null,
    motivoTipo: l.motivo_tipo as AssuncaoLinha["motivoTipo"],
    motivoTexto: (l.motivo_texto as string | null) ?? null,
    inicio: l.inicio as string,
    ultimoAcesso: l.ultimo_acesso as string,
    fim: (l.fim as string | null) ?? null,
    fimTipo: (l.fim_tipo as AssuncaoLinha["fimTipo"]) ?? null,
  }));
}

/**
 * T-262 — marca "ainda aqui" na assunção deste navegador (a RPC só escreve se o
 * último acesso tem mais de 5 min). Chamada no layout enquanto o Master assume.
 * Falha nunca derruba a página.
 */
export async function tocarAssuncaoAtual(): Promise<void> {
  try {
    const id = await getAssuncaoId();
    if (!id) return;
    const supabase = await createServerClient();
    await supabase.rpc("platform_assuncao_tocar", { p_id: id });
  } catch {
    // trilha é melhor-esforço: sem o toque, o fim cai em "expiração da sessão"
  }
}
