import "server-only";

import { logger } from "@/lib/logger";
import { adminSql } from "@/lib/supabase-admin";
import { createServerClient } from "@/lib/supabase-server";
import type { PoliticaPublica, PoliticaVersao } from "./politica";

const COLUNAS = "versao, tipo, url, texto, canal_email, encarregado_nome, criado_em";

/** Cliente do usuário logado (RLS: só o próprio). Nulo se não houver sessão ou a leitura falhar. */
export async function getClienteDoUsuario(): Promise<{ id: string; nome: string; slug: string } | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("tenant").select("id, nome, slug").maybeSingle();
  if (error || !data) {
    if (error) logger.warn({ err: error }, "[lgpd] getClienteDoUsuario");
    return null;
  }
  return { id: String(data.id), nome: String(data.nome), slug: String(data.slug) };
}

/** Versões da política do cliente do usuário, da mais nova para a mais antiga (RLS: só do próprio cliente). */
export async function listVersoesPolitica(): Promise<PoliticaVersao[]> {
  const supabase = await createServerClient();
  const { data, error } = await supabase
    .from("tenant_politica_privacidade")
    .select(COLUNAS)
    .order("versao", { ascending: false });
  if (error) {
    logger.warn({ err: error }, "[lgpd] listVersoesPolitica");
    return [];
  }
  return (data ?? []) as PoliticaVersao[];
}

/**
 * Política vigente por slug, para a rota pública `/privacidade/<slug>` (sem login). Conexão do dono, só cliente
 * ativo e só os campos da política. Cliente inexistente: null. Sem política cadastrada: `politica` nula (modelo).
 */
export async function getPoliticaPublicaPorSlug(slug: string): Promise<PoliticaPublica | null> {
  if (!/^[a-z0-9][a-z0-9-]{0,80}$/.test(slug)) return null;
  try {
    const rows = await adminSql()`
      select t.nome, t.slug, p.versao, p.tipo, p.url, p.texto, p.canal_email, p.encarregado_nome, p.criado_em
        from public.tenant t
        left join lateral (
          select * from public.tenant_politica_privacidade x where x.tenant_id = t.id order by x.versao desc limit 1
        ) p on true
       where t.slug = ${slug} and t.status = 'ativo'
       limit 1`;
    const r = rows[0];
    if (!r) return null;
    return {
      cliente: String(r.nome),
      slug: String(r.slug),
      politica:
        r.versao == null
          ? null
          : {
              versao: Number(r.versao),
              tipo: r.tipo === "link" ? "link" : "texto",
              url: (r.url as string | null) ?? null,
              texto: (r.texto as string | null) ?? null,
              canal_email: String(r.canal_email),
              encarregado_nome: String(r.encarregado_nome),
              criado_em: new Date(r.criado_em as string | Date).toISOString(),
            },
    };
  } catch (err) {
    logger.error({ err }, "[lgpd] getPoliticaPublicaPorSlug");
    return null;
  }
}

/** Slug do cliente dono de uma carga, pelo código (ticket público e mensagem ao motorista). */
export async function getSlugDaCarga(codigo: string): Promise<string | null> {
  try {
    const rows = await adminSql()`
      select t.slug from public.saida_carga s join public.tenant t on t.id = s.tenant_id
       where s.codigo = ${codigo} order by s.data_hora asc limit 1`;
    return rows[0] ? String(rows[0].slug) : null;
  } catch (err) {
    logger.error({ err }, "[lgpd] getSlugDaCarga");
    return null;
  }
}

/** Dados do cliente de um convite (token de uso único): nome e slug, para a caixa de aceite. */
export async function getClienteDoConvite(token: string): Promise<{ nome: string; slug: string } | null> {
  if (!token) return null;
  try {
    const rows = await adminSql()`
      select t.nome, t.slug
        from neon_auth.verification v
        join public.app_user u on u.id::text = v.value
        join public.tenant t on t.id = u.tenant_id
       where v.identifier = ${`reset-password:${token}`} and v."expiresAt" > now()
       limit 1`;
    return rows[0] ? { nome: String(rows[0].nome), slug: String(rows[0].slug) } : null;
  } catch (err) {
    logger.error({ err }, "[lgpd] getClienteDoConvite");
    return null;
  }
}
