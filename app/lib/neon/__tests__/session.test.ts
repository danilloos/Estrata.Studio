// T-224 F3 (C-15) — o JWT só vale com algoritmo esperado e, quando configurado,
// emissor/audiência esperados.
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SignJWT, exportJWK, generateKeyPair } from "jose";

let privada: CryptoKey;
let publicaJwk: Record<string, unknown>;

vi.mock("jose", async (orig) => {
  const real = await orig<typeof import("jose")>();
  return {
    ...real,
    createRemoteJWKSet: () => async () => real.importJWK(publicaJwk as never, "EdDSA"),
  };
});
vi.mock("../auth-client", () => ({ getJwt: vi.fn() }));

import { verificarJwt } from "../session";

async function emitir(claims: { iss?: string; aud?: string; alg?: string } = {}) {
  let jwt = new SignJWT({ email: "a@x.com" })
    .setProtectedHeader({ alg: claims.alg ?? "EdDSA" })
    .setSubject("u1")
    .setExpirationTime("5m");
  if (claims.iss) jwt = jwt.setIssuer(claims.iss);
  if (claims.aud) jwt = jwt.setAudience(claims.aud);
  return jwt.sign(privada);
}

beforeAll(async () => {
  process.env.NEON_AUTH_BASE_URL = "https://auth.exemplo.test";
  const par = await generateKeyPair("EdDSA", { extractable: true });
  privada = par.privateKey as CryptoKey;
  publicaJwk = (await exportJWK(par.publicKey)) as Record<string, unknown>;
});

afterEach(() => {
  delete process.env.NEON_AUTH_JWT_ISSUER;
  delete process.env.NEON_AUTH_JWT_AUDIENCE;
});

describe("verificarJwt", () => {
  it("aceita token válido quando emissor/audiência não estão configurados", async () => {
    expect((await verificarJwt(await emitir()))?.id).toBe("u1");
  });

  it("emissor configurado: token com iss errado é recusado", async () => {
    process.env.NEON_AUTH_JWT_ISSUER = "https://auth.exemplo.test";
    expect(await verificarJwt(await emitir({ iss: "https://outro.test" }))).toBeNull();
  });

  it("emissor configurado: token sem iss é recusado", async () => {
    process.env.NEON_AUTH_JWT_ISSUER = "https://auth.exemplo.test";
    expect(await verificarJwt(await emitir())).toBeNull();
  });

  it("emissor configurado: token com iss certo passa", async () => {
    process.env.NEON_AUTH_JWT_ISSUER = "https://auth.exemplo.test";
    expect((await verificarJwt(await emitir({ iss: "https://auth.exemplo.test" })))?.id).toBe("u1");
  });

  it("audiência configurada: aud errada é recusada", async () => {
    process.env.NEON_AUTH_JWT_AUDIENCE = "pavicycle";
    expect(await verificarJwt(await emitir({ aud: "outro" }))).toBeNull();
  });

  it("algoritmo fora da lista (HS256) é recusado", async () => {
    // Token montado à mão: a lista de algoritmos é conferida antes da assinatura.
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const exp = Math.floor(Date.now() / 1000) + 300;
    const hs = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: "u1", exp })}.assinatura`;
    expect(await verificarJwt(hs)).toBeNull();
  });
});
