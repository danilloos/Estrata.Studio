// Migração do serviço de login: cria e versiona as tabelas do esquema neon_auth num banco Postgres de servidor próprio.
//
//   node src/migrar.mjs          (variáveis: AUTH_MIGRACAO_URL, senão DATABASE_URL; AUTH_DB_PAPEL, padrão auth_servico)
//
// Roda com a conexão do DONO do banco: as tabelas ficam do dono, e o papel do serviço (o que o serviço de login usa em
// execução) recebe só o acesso ao esquema neon_auth. Idempotente; o registro fica em neon_auth._migracoes; uma
// trava de sessão do Postgres impede duas execuções ao mesmo tempo.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { criarLog } from "./log.mjs";

const DIR = fileURLToPath(new URL("../migracoes/", import.meta.url));
const TRAVA = 4_208_001; // chave arbitrária da trava de sessão

/** Lê a pasta: arquivos NNNN_nome.sql, sem versão repetida, começando em 0001 e sem lacuna. */
export function listarMigracoes(dir = DIR) {
  const arquivos = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const lista = [];
  for (const f of arquivos) {
    const m = f.match(/^(\d{4})_([a-z0-9_]+)\.sql$/);
    if (!m) throw new Error(`nome de migração fora do padrão NNNN_nome.sql: ${f}`);
    if (lista.some((x) => x.versao === m[1])) throw new Error(`versão repetida: ${m[1]}`);
    lista.push({ versao: m[1], nome: m[2], arquivo: f, sql: readFileSync(join(dir, f), "utf8") });
  }
  lista.forEach((x, i) => {
    if (Number(x.versao) !== i + 1) throw new Error(`lacuna na numeração: esperava ${String(i + 1).padStart(4, "0")}, achei ${x.versao}`);
  });
  return lista;
}

/** Aplica as pendentes, cada uma com o seu registro na mesma transação. Devolve as versões aplicadas. */
export async function aplicarMigracoes(client, migracoes, log) {
  await client.query("select pg_advisory_lock($1)", [TRAVA]);
  try {
    await client.query("create schema if not exists neon_auth");
    await client.query(
      "create table if not exists neon_auth._migracoes (versao text primary key, nome text not null, aplicada_em timestamptz not null default now())"
    );
    const { rows } = await client.query("select versao, nome from neon_auth._migracoes");
    const registradas = new Map(rows.map((r) => [r.versao, r.nome]));
    const aplicadas = [];
    for (const m of migracoes) {
      if (registradas.has(m.versao)) {
        if (registradas.get(m.versao) !== m.nome) throw new Error(`versão ${m.versao} registrada com outro nome (${registradas.get(m.versao)}): abortando`);
        continue;
      }
      await client.query("begin");
      try {
        await client.query(m.sql);
        await client.query("insert into neon_auth._migracoes (versao, nome) values ($1, $2)", [m.versao, m.nome]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback");
        throw e;
      }
      aplicadas.push(m.versao);
      log.info("migração aplicada", { versao: m.versao, nome: m.nome });
    }
    return aplicadas;
  } finally {
    await client.query("select pg_advisory_unlock($1)", [TRAVA]);
  }
}

/** Dá ao papel do serviço o acesso ao esquema neon_auth (e só a ele). Falso, com aviso, se o papel não existe. */
export async function concederAoPapel(client, papel, log) {
  const { rows } = await client.query("select 1 from pg_roles where rolname = $1", [papel]);
  if (!rows.length) {
    log.warn("papel do serviço não existe: nenhuma concessão feita (o serviço precisa de um papel com acesso ao esquema neon_auth)", { papel });
    return false;
  }
  const id = (await client.query("select quote_ident($1) as i", [papel])).rows[0].i;
  await client.query(`grant usage on schema neon_auth to ${id}`);
  await client.query(`grant select, insert, update, delete on all tables in schema neon_auth to ${id}`);
  await client.query(`alter default privileges in schema neon_auth grant select, insert, update, delete on tables to ${id}`);
  log.info("acesso ao esquema neon_auth concedido ao papel do serviço", { papel });
  return true;
}

async function principal() {
  const log = criarLog(process.env.LOG_LEVEL || "info");
  const url = process.env.AUTH_MIGRACAO_URL?.trim() || process.env.DATABASE_URL?.trim();
  if (!url) {
    process.stderr.write("Migração do login: defina AUTH_MIGRACAO_URL (conexão do dono do banco) ou DATABASE_URL.\n");
    process.exit(1);
  }
  const client = new pg.Client({ connectionString: url });
  try {
    await client.connect();
    const aplicadas = await aplicarMigracoes(client, listarMigracoes(), log);
    await concederAoPapel(client, process.env.AUTH_DB_PAPEL?.trim() || "auth_servico", log);
    log.info("migração do login concluída", { aplicadas });
  } catch (e) {
    log.error("falha na migração do login", { erro: String(e?.message ?? e) });
    process.exitCode = 1;
  } finally {
    await client.end().catch(() => {});
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await principal();
