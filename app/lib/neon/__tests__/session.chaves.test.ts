// Falha na BUSCA das chaves (cache frio ou vencido com o serviço de login fora) é indisponibilidade, não token
// inválido: não apaga cookie. Token inválido de verdade (assinatura, validade, emissor, algoritmo) segue recusado.
// Nos dois casos NUNCA há acesso: sem conseguir verificar o token, nada protegido é servido.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SignJWT, errors, exportJWK, generateKeyPair } from "jose";

let privada: CryptoKey;
let outraPrivada: CryptoKey;
let publicaJwk: Record<string, unknown>;
let resolverImpl: () => Promise<unknown>;
const buscas = vi.fn();

vi.mock("jose", async (orig) => {
  const real = await orig<typeof import("jose")>();
  return {
    ...real,
    createRemoteJWKSet: () => async () => {
      buscas();
      return resolverImpl();
    },
  };
});
vi.mock("../auth-client", () => ({ getJwt: vi.fn(), renovarJwt: vi.fn() }));

import { reiniciarMemoriaDoLogin, verificarJwt, verificarJwtDetalhado } from "../session";

async function emitir(opts: { chave?: CryptoKey; iss?: string } = {}) {
  let jwt = new SignJWT({ email: "a@x.com" })
    .setProtectedHeader({ alg: "EdDSA" })
    .setSubject("u1")
    .setExpirationTime("5m");
  if (opts.iss) jwt = jwt.setIssuer(opts.iss);
  return jwt.sign(opts.chave ?? privada);
}

const chavesOk = async () => (await import("jose")).importJWK(publicaJwk as never, "EdDSA");

beforeAll(async () => {
  process.env.NEON_AUTH_BASE_URL = "https://auth.exemplo.test";
  const par = await generateKeyPair("EdDSA", { extractable: true });
  privada = par.privateKey as CryptoKey;
  publicaJwk = (await exportJWK(par.publicKey)) as Record<string, unknown>;
  outraPrivada = (await generateKeyPair("EdDSA")).privateKey as CryptoKey;
});

beforeEach(() => {
  buscas.mockClear();
  reiniciarMemoriaDoLogin();
  resolverImpl = chavesOk;
});
afterEach(() => {
  delete process.env.NEON_AUTH_JWT_ISSUER;
});

describe("verificarJwtDetalhado — token", () => {
  it("válido: ok, com o usuário", async () => {
    expect(await verificarJwtDetalhado(await emitir())).toMatchObject({ estado: "ok", user: { id: "u1" } });
  });

  it("vencido: inválido (a sessão pode ser renovada; não é queda)", async () => {
    const vencido = await new SignJWT({})
      .setProtectedHeader({ alg: "EdDSA" })
      .setSubject("u1")
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(privada);
    expect(await verificarJwtDetalhado(vencido)).toEqual({ estado: "invalido" });
  });

  it("assinatura de outra chave: inválido", async () => {
    expect(await verificarJwtDetalhado(await emitir({ chave: outraPrivada }))).toEqual({ estado: "invalido" });
  });

  it("emissor errado: inválido", async () => {
    process.env.NEON_AUTH_JWT_ISSUER = "https://auth.exemplo.test";
    expect(await verificarJwtDetalhado(await emitir({ iss: "https://outro.test" }))).toEqual({ estado: "invalido" });
  });

  it("texto que nem é token: inválido", async () => {
    expect(await verificarJwtDetalhado("isto-nao-e-um-jwt")).toEqual({ estado: "invalido" });
  });

  it("sem token: inválido", async () => {
    expect(await verificarJwtDetalhado(undefined)).toEqual({ estado: "invalido" });
    expect(await verificarJwtDetalhado("")).toEqual({ estado: "invalido" });
  });

  it("chave que não existe no conjunto de chaves (kid desconhecido): inválido", async () => {
    resolverImpl = async () => {
      throw new errors.JWKSNoMatchingKey();
    };
    expect(await verificarJwtDetalhado(await emitir())).toEqual({ estado: "invalido" });
  });
});

describe("verificarJwtDetalhado — busca das chaves falha (login fora)", () => {
  const falhas: [string, () => unknown][] = [
    ["conexão recusada (fetch failed)", () => new TypeError("fetch failed")],
    ["tempo esgotado", () => new errors.JWKSTimeout()],
    ["resposta que não é 200", () => new errors.JOSEError("Expected 200 OK from the JSON Web Key Set HTTP response")],
    ["conjunto de chaves ilegível", () => new errors.JWKSInvalid("JSON Web Key Set malformed")],
  ];

  it.each(falhas)("%s: indisponível, nunca ok e nunca inválido", async (_nome, erro) => {
    resolverImpl = async () => {
      throw erro();
    };
    expect(await verificarJwtDetalhado(await emitir())).toEqual({ estado: "indisponivel" });
  });

  it("SEGURANÇA: a verificação compatível (`verificarJwt`) devolve null, sem acesso", async () => {
    resolverImpl = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await verificarJwt(await emitir())).toBeNull();
  });

  it("SEGURANÇA: com as chaves fora, token FORJADO também não passa (indisponível, nunca ok)", async () => {
    resolverImpl = async () => {
      throw new TypeError("fetch failed");
    };
    const forjado = await emitir({ chave: outraPrivada });
    const r = await verificarJwtDetalhado(forjado);
    expect(r.estado).not.toBe("ok");
  });

  it("o serviço de login volta: a próxima verificação já passa (nada fica gravado como queda)", async () => {
    const token = await emitir();
    resolverImpl = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await verificarJwtDetalhado(token)).toEqual({ estado: "indisponivel" });
    resolverImpl = chavesOk;
    expect((await verificarJwtDetalhado(token)).estado).toBe("ok");
  });

  it("SEGURANÇA: só falha da BUSCA das chaves vale como queda; token malformado que quebra dentro da verificação é inválido", async () => {
    // Cabeçalho diz RS256, mas a chave do serviço é EdDSA: a biblioteca recusa o tipo de chave (não é busca de chaves).
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const estranho = `${b64({ alg: "RS256", typ: "JWT" })}.${b64({ sub: "u1", exp: Math.floor(Date.now() / 1000) + 300 })}.${Buffer.from("x").toString("base64url")}`;
    expect(await verificarJwtDetalhado(estranho)).toEqual({ estado: "invalido" });
  });
});
