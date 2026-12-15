import { test } from "node:test";
import assert from "node:assert/strict";
import { lerConfig } from "../src/config.mjs";

const SEGREDO = "s".repeat(24) + "A1b2C3d4E5f6G7h8"; // 40 caracteres
const BASE = {
  DATABASE_URL: "postgresql://auth_servico:x@db:5432/estrata",
  BETTER_AUTH_SECRET: SEGREDO,
  BETTER_AUTH_URL: "http://auth:3000",
  AUTH_TRUSTED_ORIGINS: "https://app.exemplo.com.br",
};

function erros(env) {
  const r = lerConfig(env);
  assert.equal(r.ok, false, "esperava recusa");
  return r.erros.join(" | ");
}

test("configuração mínima válida: padrões", () => {
  const r = lerConfig(BASE);
  assert.equal(r.ok, true);
  assert.deepEqual(r.config, {
    databaseUrl: BASE.DATABASE_URL,
    secret: SEGREDO,
    baseUrl: "http://auth:3000",
    basePath: "/auth",
    trustedOrigins: ["https://app.exemplo.com.br"],
    porta: 3000,
    jwksArquivo: null,
    jwksIntervaloS: 5,
    jwksEsperaMs: 500,
    rotacaoDias: 90,
    gracaDias: 2,
    jwtValidadeS: 300,
    nivelLog: "info",
  });
});

test("validade do token de acesso: padrão 300 s, aceita de 120 a 900, recusa o resto", () => {
  assert.equal(lerConfig({ ...BASE, AUTH_JWT_VALIDADE_S: "120" }).config.jwtValidadeS, 120);
  assert.equal(lerConfig({ ...BASE, AUTH_JWT_VALIDADE_S: "900" }).config.jwtValidadeS, 900);
  assert.equal(lerConfig({ ...BASE, AUTH_JWT_VALIDADE_S: "600" }).config.jwtValidadeS, 600);
  for (const ruim of ["119", "901", "0", "-5", "5m", "abc", "300.5"]) {
    assert.match(erros({ ...BASE, AUTH_JWT_VALIDADE_S: ruim }), /AUTH_JWT_VALIDADE_S/, ruim);
  }
});

test("sem segredo: recusa e diz o nome da variável", () => {
  const { BETTER_AUTH_SECRET: _, ...sem } = BASE;
  assert.match(erros(sem), /BETTER_AUTH_SECRET/);
});

test("segredo curto ou de exemplo: recusa", () => {
  assert.match(erros({ ...BASE, BETTER_AUTH_SECRET: "curto" }), /BETTER_AUTH_SECRET.*32/);
  assert.match(erros({ ...BASE, BETTER_AUTH_SECRET: "TROQUE-ESTE-VALOR-" + "x".repeat(30) }), /BETTER_AUTH_SECRET.*exemplo/i);
});

test("sem banco: recusa; URL que não é Postgres: recusa", () => {
  const { DATABASE_URL: _, ...sem } = BASE;
  assert.match(erros(sem), /DATABASE_URL/);
  assert.match(erros({ ...BASE, DATABASE_URL: "mysql://x" }), /DATABASE_URL/);
});

test("endereço do serviço: obrigatório, http(s), sem caminho", () => {
  const { BETTER_AUTH_URL: _, ...sem } = BASE;
  assert.match(erros(sem), /BETTER_AUTH_URL/);
  assert.match(erros({ ...BASE, BETTER_AUTH_URL: "auth:3000" }), /BETTER_AUTH_URL/);
  assert.match(erros({ ...BASE, BETTER_AUTH_URL: "http://auth:3000/auth" }), /BETTER_AUTH_URL.*caminho|AUTH_BASE_PATH/);
  assert.equal(lerConfig({ ...BASE, BETTER_AUTH_URL: "http://auth:3000/" }).config.baseUrl, "http://auth:3000");
});

test("caminho base: começa com barra, sem barra final", () => {
  assert.equal(lerConfig({ ...BASE, AUTH_BASE_PATH: "/login" }).config.basePath, "/login");
  assert.match(erros({ ...BASE, AUTH_BASE_PATH: "login" }), /AUTH_BASE_PATH/);
  assert.match(erros({ ...BASE, AUTH_BASE_PATH: "/login/" }), /AUTH_BASE_PATH/);
});

test("origens confiáveis: obrigatórias, lista por vírgula, só origem http(s), sem curinga", () => {
  const { AUTH_TRUSTED_ORIGINS: _, ...sem } = BASE;
  assert.match(erros(sem), /AUTH_TRUSTED_ORIGINS/);
  const r = lerConfig({ ...BASE, AUTH_TRUSTED_ORIGINS: " https://a.exemplo.com.br/ , http://localhost:3000 " });
  assert.deepEqual(r.config.trustedOrigins, ["https://a.exemplo.com.br", "http://localhost:3000"]);
  assert.match(erros({ ...BASE, AUTH_TRUSTED_ORIGINS: "*" }), /AUTH_TRUSTED_ORIGINS/);
  assert.match(erros({ ...BASE, AUTH_TRUSTED_ORIGINS: "app.exemplo.com.br" }), /AUTH_TRUSTED_ORIGINS/);
});

test("porta, intervalo, rotação e graça: números válidos ou recusa", () => {
  const r = lerConfig({ ...BASE, PORT: "8080", AUTH_JWKS_INTERVALO_S: "2", AUTH_JWKS_ROTACAO_DIAS: "0", AUTH_JWKS_GRACA_DIAS: "7" });
  assert.equal(r.config.porta, 8080);
  assert.equal(r.config.jwksIntervaloS, 2);
  assert.equal(r.config.rotacaoDias, 0);
  assert.equal(r.config.gracaDias, 7);
  assert.match(erros({ ...BASE, PORT: "abc" }), /PORT/);
  assert.match(erros({ ...BASE, AUTH_JWKS_INTERVALO_S: "0" }), /AUTH_JWKS_INTERVALO_S/);
  assert.match(erros({ ...BASE, AUTH_JWKS_ROTACAO_DIAS: "-1" }), /AUTH_JWKS_ROTACAO_DIAS/);
});

test("espera depois do aviso de chave nova: padrão 500 ms, de 0 a 5000", () => {
  assert.equal(lerConfig({ ...BASE, AUTH_JWKS_ESPERA_MS: "0" }).config.jwksEsperaMs, 0);
  assert.equal(lerConfig({ ...BASE, AUTH_JWKS_ESPERA_MS: "1200" }).config.jwksEsperaMs, 1200);
  assert.match(erros({ ...BASE, AUTH_JWKS_ESPERA_MS: "6000" }), /AUTH_JWKS_ESPERA_MS/);
  assert.match(erros({ ...BASE, AUTH_JWKS_ESPERA_MS: "x" }), /AUTH_JWKS_ESPERA_MS/);
});

test("arquivo do JWKS: caminho absoluto", () => {
  assert.equal(lerConfig({ ...BASE, AUTH_JWKS_ARQUIVO: "/compartilhado/jwks.json" }).config.jwksArquivo, "/compartilhado/jwks.json");
  assert.match(erros({ ...BASE, AUTH_JWKS_ARQUIVO: "jwks.json" }), /AUTH_JWKS_ARQUIVO/);
});

test("vários erros juntos: todos aparecem de uma vez", () => {
  const e = erros({});
  for (const nome of ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "AUTH_TRUSTED_ORIGINS"]) assert.match(e, new RegExp(nome));
});

test("o segredo nunca aparece nas mensagens de erro", () => {
  const e = erros({ ...BASE, BETTER_AUTH_SECRET: "segredo-curto-123", BETTER_AUTH_URL: "x" });
  assert.doesNotMatch(e, /segredo-curto-123/);
});
