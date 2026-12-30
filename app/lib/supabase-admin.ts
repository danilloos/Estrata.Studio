import "server-only";

import postgres, { type PostgresType, type Sql } from "postgres";
import { QueryBuilder, rpcDireto, type DbResult } from "@/lib/db/sql-builder";
import { criarStorage } from "@/lib/neon/storage";

/**
 * Cliente privilegiado (sem RLS) — SPECS §Migracao-Neon §1, fase M2.
 * Server-only (garantia mecânica via `import "server-only"`).
 *
 * Substitui o `service_role` do Supabase. O Data API do Neon não tem papel
 * privilegiado, então estas operações vão por conexão Postgres direta como o
 * dono do banco, com a mesma API de construtor que os chamadores já usavam
 * (`lib/db/sql-builder`). Usuários do Auth (convite, bloqueio, remoção) NÃO
 * passam por aqui: vivem em `lib/neon/auth-client` (admin do Neon Auth).
 *
 * Uso: área `/admin` e importações. Fora delas, leitura pelo dono só quando o chamador já provou o acesso
 * pela RLS e só um resultado mínimo sai do servidor (hoje: `notificarNcCargaRetida` e a situação do laboratório
 * do lote, `listFichasMediaDoLote`). Para tudo que a RLS já resolve, usar `createServerClient()`.
 */

let sql: Sql | null = null;

/**
 * Coluna `date` (tipo 1082) como texto "AAAA-MM-DD", igual à API de dados. Sem isto o postgres.js devolve `Date`, e
 * quem formata o texto quebra. Só a leitura muda: sem `serialize`, a gravação segue o padrão da biblioteca.
 */
const DATA_COMO_TEXTO = { to: 1082, from: [1082], parse: (v: string) => v } as PostgresType<string>;

function conexao(): Sql {
  if (!sql) {
    const url = process.env.DATABASE_URL_ADMIN || process.env.NEON_DATABASE_URL;
    if (!url) throw new Error("[db-admin] DATABASE_URL_ADMIN/NEON_DATABASE_URL não configurada");
    // `prepare: false` — compatível com o pooler (PgBouncer em modo transação).
    sql = postgres(url, { max: 5, prepare: false, idle_timeout: 20, onnotice: () => {}, types: { dataTexto: DATA_COMO_TEXTO } }) as unknown as Sql;
  }
  return sql;
}

/** Conexão direta privilegiada (para módulos que precisam de SQL puro, ex.: `lib/neon/usuarios`). */
export function adminSql(): Sql {
  return conexao();
}

export function createAdminClient() {
  const db = conexao();
  return {
    from: <T = any>(tabela: string) => new QueryBuilder<T>(db, tabela),
    rpc: <T = any>(fn: string, args?: Record<string, unknown>): Promise<DbResult<T>> =>
      rpcDireto<T>(db, fn, args),
    storage: criarStorage({}),
  };
}

export type AdminClient = ReturnType<typeof createAdminClient>;
