import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { listarMigracoes, aplicarMigracoes, concederAoPapel } from "../src/migrar.mjs";

const DIR_REAL = fileURLToPath(new URL("../migracoes/", import.meta.url));
const silencioso = { info() {}, warn() {}, error() {}, debug() {} };

function pastaCom(arquivos) {
  const dir = mkdtempSync(join(tmpdir(), "mig-"));
  for (const [nome, sql] of Object.entries(arquivos)) writeFileSync(join(dir, nome), sql);
  return dir;
}

test("lista as migrações reais em ordem, a partir de 0001", () => {
  const l = listarMigracoes(DIR_REAL);
  assert.equal(l[0].versao, "0001");
  assert.equal(l[0].nome, "neon_auth");
  assert.match(l[0].sql, /create schema if not exists neon_auth/);
});

test("recusa nome fora do padrão, versão repetida e lacuna", () => {
  const ruim = pastaCom({ "0001_a.sql": "select 1", "x.sql": "select 1" });
  assert.throws(() => listarMigracoes(ruim), /nome/i);
  const repetida = pastaCom({ "0001_a.sql": "select 1", "0001_b.sql": "select 1" });
  assert.throws(() => listarMigracoes(repetida), /repetida/i);
  const lacuna = pastaCom({ "0001_a.sql": "select 1", "0003_c.sql": "select 1" });
  assert.throws(() => listarMigracoes(lacuna), /lacuna/i);
  for (const d of [ruim, repetida, lacuna]) rmSync(d, { recursive: true });
});

// Integração: precisa de um Postgres descartável. TEST_DATABASE_URL aponta para um banco VAZIO (será usado e limpo).
const URL_TESTE = process.env.TEST_DATABASE_URL;

test("aplica no banco, registra, é idempotente e concede ao papel do serviço", { skip: !URL_TESTE && "sem TEST_DATABASE_URL" }, async () => {
  const c = new pg.Client({ connectionString: URL_TESTE });
  await c.connect();
  try {
    await c.query("drop schema if exists neon_auth cascade");
    await c.query("do $$ begin if not exists (select 1 from pg_roles where rolname='est_o4_papel') then create role est_o4_papel nologin; end if; end $$");
    const migracoes = listarMigracoes(DIR_REAL);
    assert.deepEqual(await aplicarMigracoes(c, migracoes, silencioso), ["0001"]);
    assert.deepEqual(await aplicarMigracoes(c, migracoes, silencioso), [], "segunda rodada não aplica nada");
    const reg = await c.query("select versao, nome from neon_auth._migracoes");
    assert.deepEqual(reg.rows, [{ versao: "0001", nome: "neon_auth" }]);
    const t = await c.query("select count(*)::int n from information_schema.tables where table_schema='neon_auth' and table_name in ('user','session','account','verification','jwks')");
    assert.equal(t.rows[0].n, 5);

    assert.equal(await concederAoPapel(c, "est_o4_papel", silencioso), true);
    const priv = await c.query("select has_table_privilege('est_o4_papel','neon_auth.\"user\"','insert') ins, has_table_privilege('est_o4_papel','neon_auth.jwks','select') sel, has_schema_privilege('est_o4_papel','public','create') cria_publico");
    assert.equal(priv.rows[0].ins, true);
    assert.equal(priv.rows[0].sel, true);
    assert.equal(priv.rows[0].cria_publico, false, "o papel do serviço não cria nada fora do neon_auth");
    assert.equal(await concederAoPapel(c, "papel_que_nao_existe", silencioso), false, "papel ausente: avisa e segue");
  } finally {
    await c.query("drop schema if exists neon_auth cascade");
    await c.query("drop owned by est_o4_papel").catch(() => {});
    await c.query("drop role if exists est_o4_papel").catch(() => {});
    await c.end();
  }
});
