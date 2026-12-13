import { test } from "node:test";
import assert from "node:assert/strict";
import { linhaDeLog, caminhoSemConsulta } from "../src/log.mjs";

test("linha é JSON de uma linha com nível, mensagem e campos", () => {
  const l = linhaDeLog("info", "ouvindo", { porta: 3000 }, 1_700_000_000_000);
  const o = JSON.parse(l);
  assert.equal(l.includes("\n"), false);
  assert.deepEqual(o, { t: "2023-11-14T22:13:20.000Z", nivel: "info", msg: "ouvindo", porta: 3000 });
});

test("campos sensíveis são mascarados, em qualquer profundidade", () => {
  const o = JSON.parse(
    linhaDeLog("error", "x", {
      token: "abc",
      Authorization: "Bearer abc",
      cookie: "c=1",
      senha: "s",
      password: "p",
      segredo: "z",
      secret: "z",
      aninhado: { accessToken: "t", ok: 1 },
      ok: "visivel",
    })
  );
  for (const k of ["token", "Authorization", "cookie", "senha", "password", "segredo", "secret"]) assert.equal(o[k], "[oculto]", k);
  assert.equal(o.aninhado.accessToken, "[oculto]");
  assert.equal(o.aninhado.ok, 1);
  assert.equal(o.ok, "visivel");
});

test("o caminho do pedido perde a consulta e o token de senha que vem no caminho", () => {
  assert.equal(caminhoSemConsulta("/auth/reset-password/abc123?callbackURL=x&token=segredo"), "/auth/reset-password/[oculto]");
  assert.equal(caminhoSemConsulta("/auth/sign-in/email?x=1"), "/auth/sign-in/email");
  assert.equal(caminhoSemConsulta("/healthz"), "/healthz");
  assert.equal(caminhoSemConsulta(undefined), "");
});
