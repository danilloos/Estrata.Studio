import "server-only";
import { APP_URL } from "@/lib/app-url";
import { logger } from "@/lib/logger";
import { alvoDoLogo } from "@/lib/logo_publica";
import { lerPublico } from "@/lib/neon/storage";
import { createAdminClient } from "@/lib/supabase-admin";

/**
 * Marca do cliente nos e-mails (DECISÃO-410): logo no topo e cor no botão. Leitura pela conexão do dono, porque
 * parte dos e-mails sai sem sessão (recuperação de senha, avisos depois da resposta). Nunca lança: sem marca, o
 * e-mail sai com a do produto.
 */
export interface MarcaEmail {
  nome: string;
  /** `tenant.cor_acento`; o contraste é ajustado na moldura. */
  cor: string | null;
  /** Medida em px já no tamanho de exibição: o Outlook de mesa ignora `max-width`. */
  logo: { url: string; largura: number; altura: number } | null;
}

interface LinhaCliente {
  nome: string;
  logo_url: string | null;
  cor_acento: string | null;
}

const COLUNAS = "nome, logo_url, cor_acento";
const LARGURA_MAX = 240;
const ALTURA_MAX = 48;
const ASSINATURA_PNG = "89504e470d0a1a0a";

/** Só PNG (o Outlook não mostra WebP), lido do armazenamento do próprio app para saber a medida e que existe. */
async function logoDoEmail(logoUrl: string | null): Promise<MarcaEmail["logo"]> {
  if (!logoUrl) return null;
  try {
    const alvo = alvoDoLogo(logoUrl);
    const res = alvo && (await lerPublico(alvo.bucket, alvo.path));
    if (!res) return null;
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length < 24 || bytes.toString("hex", 0, 8) !== ASSINATURA_PNG) return null;
    const largura = bytes.readUInt32BE(16);
    const altura = bytes.readUInt32BE(20);
    if (!largura || !altura) return null;
    const escala = Math.min(LARGURA_MAX / largura, ALTURA_MAX / altura);
    return {
      url: new URL(logoUrl, APP_URL).href,
      largura: Math.max(1, Math.round(largura * escala)),
      altura: Math.max(1, Math.round(altura * escala)),
    };
  } catch (err) {
    logger.warn({ err }, "[notifications.marca] logo do cliente");
    return null;
  }
}

async function montar(c: LinhaCliente | null | undefined): Promise<MarcaEmail | null> {
  return c?.nome ? { nome: c.nome, cor: c.cor_acento, logo: await logoDoEmail(c.logo_url) } : null;
}

export async function marcaDoCliente(tenantId: string): Promise<MarcaEmail | null> {
  try {
    const { data, error } = await createAdminClient().from("tenant").select(COLUNAS).eq("id", tenantId).limit(1);
    if (error) throw error;
    return await montar((data as LinhaCliente[] | null)?.[0]);
  } catch (err) {
    logger.warn({ err }, "[notifications.marcaDoCliente]");
    return null;
  }
}

/** O cliente de quem recebe. Endereço sem conta, ou em mais de um cliente: nulo. */
export async function marcaDoDestinatario(email: string): Promise<MarcaEmail | null> {
  try {
    const { data, error } = await createAdminClient()
      .from("app_user")
      .select(`tenant_id, tenant:tenant_id(${COLUNAS})`)
      .in("email", [email, email.toLowerCase()])
      .limit(2);
    if (error) throw error;
    const linhas = (data ?? []) as unknown as { tenant_id: string; tenant: LinhaCliente | LinhaCliente[] | null }[];
    if (new Set(linhas.map((l) => l.tenant_id)).size !== 1) return null;
    const { tenant } = linhas[0];
    return await montar(Array.isArray(tenant) ? tenant[0] : tenant);
  } catch (err) {
    logger.warn({ err }, "[notifications.marcaDoDestinatario]");
    return null;
  }
}
