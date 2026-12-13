import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// O serviço recusa subir sem segredo (e sem o resto da configuração obrigatória), com código de saída 1 e uma
// mensagem que diz o que falta, sem imprimir valores.

const INDEX = fileURLToPath(new URL("../src/index.mjs", import.meta.url));

function subir(env) {
  return spawnSync(process.execPath, [INDEX], { env: { PATH: process.env.PATH, ...env }, encoding: "utf8", timeout: 20_000 });
}

test("sem BETTER_AUTH_SECRET: sai com código 1 e cita a variável", () => {
  const r = subir({
    DATABASE_URL: "postgresql://x:y@127.0.0.1:1/estrata",
    BETTER_AUTH_URL: "http://auth:3000",
    AUTH_TRUSTED_ORIGINS: "https://app.exemplo.com.br",
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /BETTER_AUTH_SECRET/);
  assert.doesNotMatch(r.stderr, /postgresql:\/\/x:y/);
});

test("segredo curto demais: sai com código 1", () => {
  const r = subir({
    DATABASE_URL: "postgresql://x:y@127.0.0.1:1/estrata",
    BETTER_AUTH_SECRET: "curto",
    BETTER_AUTH_URL: "http://auth:3000",
    AUTH_TRUSTED_ORIGINS: "https://app.exemplo.com.br",
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /BETTER_AUTH_SECRET/);
  assert.doesNotMatch(r.stderr, /curto/);
});

test("ambiente vazio: sai com código 1 e lista tudo que falta", () => {
  const r = subir({});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /DATABASE_URL/);
  assert.match(r.stderr, /AUTH_TRUSTED_ORIGINS/);
});
