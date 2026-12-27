import "server-only";
import type { Sql, TransactionSql } from "postgres";
import { notificarCadastroEmpresaAlterado } from "@/lib/notifications/templates";
import { logger } from "@/lib/logger";
import { adminSql } from "@/lib/supabase-admin";

/** Nome e CNPJ: os dados que identificam a empresa nos relatórios. */
export interface IdentidadeEmpresa {
  nome: string;
  cnpj: string | null;
}

/** Informa à trilha quem está gravando (0237). Vale só até o fim da transação; `autor` sai da sessão, nunca do navegador. */
export async function informarAutor(tx: Sql | TransactionSql, autor: string): Promise<void> {
  await tx`select set_config('app.autor', ${autor}, true)`;
}

/**
 * Grava a empresa pela conexão do dono, com o autor na trilha. Campo `undefined` não muda. Devolve nome e CNPJ de antes;
 * lança o erro do banco.
 */
export async function gravarEmpresa(
  autor: string,
  tenantId: string,
  mudanca: Record<string, string | number | null | undefined>,
): Promise<IdentidadeEmpresa | undefined> {
  const colunas = Object.fromEntries(Object.entries(mudanca).filter(([, v]) => v !== undefined));
  return adminSql().begin(async (tx) => {
    await informarAutor(tx, autor);
    const [antes] = await tx<IdentidadeEmpresa[]>`select nome, cnpj from public.tenant where id = ${tenantId} for update`;
    await tx`update public.tenant set ${tx(colunas)} where id = ${tenantId}`;
    return antes;
  });
}

const digitos = (cnpj: string | null) => (cnpj ?? "").replace(/\D/g, "");

/**
 * DECISÃO-417: o cliente trocou o próprio nome ou CNPJ, e os administradores da plataforma recebem o valor antigo e o
 * novo. A troca já vale quando isto roda: falha de leitura ou de envio só fica no registro.
 */
export async function avisarTrocaDeIdentidade(
  tenantId: string,
  antes: IdentidadeEmpresa,
  depois: IdentidadeEmpresa,
): Promise<void> {
  if (antes.nome === depois.nome && digitos(antes.cnpj) === digitos(depois.cnpj)) return;
  try {
    const masters = await adminSql()<{ nome: string; email: string }[]>`
      select a.nome, u.email
        from public.platform_admin p
        join public.app_user a on a.id = p.id and a.cancelada_em is null
        join neon_auth."user" u on u.id = p.id and u.banned is not true`;
    const envios = await Promise.allSettled(
      masters.map((m) => notificarCadastroEmpresaAlterado({ email: m.email, nome: m.nome, tenantId, antes, depois })),
    );
    for (const e of envios) {
      if (e.status === "rejected") logger.warn({ err: e.reason, tenantId }, "[admin.avisarTrocaDeIdentidade] envio");
    }
  } catch (err) {
    logger.warn({ err, tenantId }, "[admin.avisarTrocaDeIdentidade]");
  }
}
