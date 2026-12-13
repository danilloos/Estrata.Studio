import { test } from "node:test";
import assert from "node:assert/strict";
import { definirPayload } from "../src/payload.mjs";

// O PostgREST troca de papel pelo claim `role`; o produto lê sub, email, name e emailVerified (lib/neon/session.ts).

const USER = {
  id: "11111111-1111-1111-1111-111111111111",
  email: "ana@exemplo.com.br",
  name: "Ana Exemplo",
  emailVerified: true,
  role: "user",
  banned: false,
  image: "x",
};

test("papel do token é sempre authenticated, mesmo com role=admin no usuário", () => {
  assert.equal(definirPayload({ user: USER }).role, "authenticated");
  assert.equal(definirPayload({ user: { ...USER, role: "admin" } }).role, "authenticated");
  assert.equal(definirPayload({ user: { ...USER, role: null } }).role, "authenticated");
});

test("leva só e-mail, nome e emailVerified (sem despejar o usuário inteiro)", () => {
  assert.deepEqual(definirPayload({ user: USER }), {
    role: "authenticated",
    email: "ana@exemplo.com.br",
    name: "Ana Exemplo",
    emailVerified: true,
  });
});

test("não leva dado sensível nem o id (o sub é do plugin)", () => {
  const p = definirPayload({ user: USER });
  for (const k of ["banned", "image", "id", "password", "role_usuario"]) assert.equal(k in p, false, k);
});
