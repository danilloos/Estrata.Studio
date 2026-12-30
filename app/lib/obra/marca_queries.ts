import "server-only";
import { autorizar, podeAdministrar } from "@/lib/auth";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { MARCA_NEUTRA, type MarcaCliente } from "./marca";

interface LinhaProjeto { id: string; nome: string; logo_url: string | null }

/**
 * Logo e nome do cliente e das concessões visíveis ao usuário (RLS).
 * Falhou a leitura: marca neutra (o topo mostra "PaviCycle"), com aviso no log.
 */
export async function carregarMarca(): Promise<MarcaCliente> {
  const supabase = await createServerClient();
  const [tenant, projetos] = await Promise.all([
    supabase.from("tenant").select("nome, logo_url").maybeSingle(),
    supabase.from("projeto").select("id, nome, logo_url").is("excluido_em", null).order("nome"),
  ]);
  if (tenant.error || projetos.error) {
    logger.warn({ err: tenant.error ?? projetos.error }, "[obra.marca] leitura falhou; topo sem logos");
  }
  const t = tenant.data as { nome: string; logo_url: string | null } | null;
  return {
    tenantNome: t?.nome ?? MARCA_NEUTRA.tenantNome,
    tenantLogoUrl: t?.logo_url ?? null,
    concessoes: ((projetos.data ?? []) as LinhaProjeto[]).map((p) => ({ id: p.id, nome: p.nome, logoUrl: p.logo_url })),
  };
}

/** Cor do cadastro do cliente (RLS). Falhou a leitura: nulo, e a tela usa a paleta do Estrata. */
export async function carregarCorDoCliente(): Promise<string | null> {
  const supabase = await createServerClient();
  const { data, error } = await supabase.from("tenant").select("cor_acento").maybeSingle();
  if (error) logger.warn({ err: error }, "[obra.marca] leitura da cor falhou; tela na paleta padrão");
  return (data as { cor_acento: string } | null)?.cor_acento ?? null;
}

/** Dashboard geral: admin do cliente e Master Admin com cliente assumido (§Home-Obras §14 D2). */
export async function podeVerPainel(): Promise<boolean> {
  return podeAdministrar(await autorizar());
}
