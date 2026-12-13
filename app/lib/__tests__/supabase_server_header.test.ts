import { describe, it, expect, vi, beforeEach } from "vitest";

const ctorMock = vi.fn();
vi.mock("@neondatabase/postgrest-js", () => ({
  NeonPostgrestClient: class {
    constructor(opts: unknown) {
      ctorMock(opts);
    }
    from() {}
    rpc() {}
    schema() {}
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("@/lib/neon/storage", () => ({ criarStorage: () => ({}) }));
vi.mock("@/lib/neon/auth-client", () => ({ signOut: vi.fn() }));
vi.mock("@/lib/neon/session", () => ({
  APP_JWT_COOKIE: "pc_jwt",
  APP_SESSION_COOKIE: "pc_session",
  jwtDaSessao: vi.fn(),
  verificarJwt: vi.fn(),
}));

import { criarDbClient } from "../supabase-server";

function headersEnviados(): Record<string, string> {
  return ctorMock.mock.calls.at(-1)![0].options.global.headers;
}

describe("criarDbClient — header do cliente assumido (T-209b)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEON_DATA_API_URL = "https://dev.example/rest";
  });

  it("manda X-Cliente-Assumido quando há cliente assumido", () => {
    criarDbClient("jwt", null, "sessao", "11111111-1111-1111-1111-111111111111");
    expect(headersEnviados()).toEqual({
      Authorization: "Bearer jwt",
      "X-Cliente-Assumido": "11111111-1111-1111-1111-111111111111",
    });
  });

  it("sem cliente assumido não manda o header", () => {
    criarDbClient("jwt", null, "sessao");
    expect(headersEnviados()).toEqual({ Authorization: "Bearer jwt" });
  });

  it("Onda 4: o endereço vem do nome antigo (hospedado) ou do neutro (servidor próprio), igual para o cliente", () => {
    criarDbClient("jwt", null, "sessao");
    expect(ctorMock.mock.calls.at(-1)![0].dataApiUrl).toBe("https://dev.example/rest");
    const antigo = process.env.NEON_DATA_API_URL;
    delete process.env.NEON_DATA_API_URL;
    process.env.DATA_API_URL = "http://rest:3000/";
    try {
      criarDbClient("jwt", null, "sessao");
      expect(ctorMock.mock.calls.at(-1)![0].dataApiUrl).toBe("http://rest:3000");
      delete process.env.DATA_API_URL;
      expect(() => criarDbClient("jwt", null, "sessao")).toThrow(/DATA_API_URL/);
    } finally {
      delete process.env.DATA_API_URL;
      process.env.NEON_DATA_API_URL = antigo;
    }
  });

  it("sem JWT não manda header nenhum (nem com cliente assumido)", () => {
    criarDbClient(null, null, null, "11111111-1111-1111-1111-111111111111");
    expect(headersEnviados()).toEqual({});
  });
});
