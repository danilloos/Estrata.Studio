import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getAuthTables } from "better-auth/db";
import { opcoesDoAuth } from "../src/auth.mjs";
import { lerConfig } from "../src/config.mjs";

// Guarda de deriva: se uma versão nova do Better Auth passar a exigir tabela ou coluna que a migração do serviço não
// cria, este teste falha antes de a instalação quebrar em execução.

const DIR = fileURLToPath(new URL("../migracoes/", import.meta.url));
const sql = readdirSync(DIR)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => readFileSync(DIR + f, "utf8"))
  .join("\n");

const { config } = lerConfig({
  DATABASE_URL: "postgresql://x:y@db/estrata",
  BETTER_AUTH_SECRET: "k".repeat(16) + "Z9y8X7w6V5u4T3s2",
  BETTER_AUTH_URL: "http://auth:3000",
  AUTH_TRUSTED_ORIGINS: "https://app.exemplo.com.br",
});

function corpoDaTabela(nome) {
  const m = sql.match(new RegExp(`create table if not exists neon_auth\\.${nome} \\(([\\s\\S]*?)\\n\\);`, "i"));
  return m ? m[1] : null;
}

test("a migração cria cada tabela e cada coluna que o Better Auth (com admin e jwt) usa", () => {
  const tabelas = getAuthTables(opcoesDoAuth(config, {}));
  for (const [, t] of Object.entries(tabelas)) {
    const nome = t.modelName === "user" ? '"user"' : t.modelName;
    const corpo = corpoDaTabela(nome);
    assert.ok(corpo, `tabela ${t.modelName} ausente na migração`);
    for (const [campo, def] of Object.entries(t.fields)) {
      const col = def.fieldName ?? campo;
      const achou = new RegExp(`(^|\\s)"?${col}"?\\s`, "m").test(corpo);
      assert.ok(achou, `coluna ${t.modelName}.${col} ausente na migração`);
    }
  }
});

test("ids são uuid (o produto compara u.id = any($1::uuid[]))", () => {
  for (const t of ["user", "session", "account", "verification", "jwks"]) {
    const corpo = corpoDaTabela(t === "user" ? '"user"' : t);
    assert.match(corpo, /id uuid primary key/i, t);
  }
  assert.equal(opcoesDoAuth(config, {}).advanced.database.generateId, "uuid");
});

// Texto "<n>s", nunca número: para o Better Auth um número em `expirationTime` é o instante ABSOLUTO do vencimento.
test("o token de acesso vence em jwtValidadeS segundos (padrão 300, não os 15 min da biblioteca)", () => {
  const jwtPlugin = (cfg) => opcoesDoAuth(cfg, {}).plugins.find((p) => p.id === "jwt");
  assert.equal(jwtPlugin(config).options.jwt.expirationTime, "300s");
  assert.equal(jwtPlugin({ ...config, jwtValidadeS: 600 }).options.jwt.expirationTime, "600s");
});

test("a migração só mexe no esquema neon_auth", () => {
  const criacoes = [...sql.matchAll(/create (?:table|schema|index)[^;\n]*?(?:if not exists )?([a-z_]+\.[a-z_"]+|[a-z_]+)/gi)];
  assert.ok(criacoes.length > 0);
  assert.doesNotMatch(sql, /create table (?:if not exists )?public\./i);
  assert.doesNotMatch(sql, /\bdrop\s+(table|schema)\b/i);
});
