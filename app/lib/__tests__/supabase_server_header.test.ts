import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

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

import { comMomentoDoRegistro, criarDbClient } from "../supabase-server";

function headersEnviados(): Record<string, string> {
  return ctorMock.mock.calls.at(-1)![0].options.global.headers;
}

describe("comMomentoDoRegistro — hora do lançamento feito sem internet (0263)", () => {
  const enviado = vi.fn(async (_entrada: unknown, _init?: RequestInit) => new Response(null));
  const pedir = () => ctorMock.mock.calls.at(-1)![0].options.global.fetch("https://dev.example/rest/x", { method: "POST", headers: { Authorization: "Bearer jwt" } });
  const cabecalhos = () => new Headers(enviado.mock.calls.at(-1)![1]?.headers);

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEON_DATA_API_URL = "https://dev.example/rest";
    vi.stubGlobal("fetch", enviado);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("dentro da chamada, o pedido ao banco leva X-Registrado-Em e mantém os outros cabeçalhos", async () => {
    criarDbClient("jwt", null, "sessao");
    await comMomentoDoRegistro("2026-12-30T10:00:00.000Z", pedir);
    expect(cabecalhos().get("X-Registrado-Em")).toBe("2026-12-30T10:00:00.000Z");
    expect(cabecalhos().get("Authorization")).toBe("Bearer jwt");
  });

  it("fora dela, ou sem hora, o cabeçalho não vai", async () => {
    criarDbClient("jwt", null, "sessao");
    await comMomentoDoRegistro("2026-12-30T10:00:00.000Z", pedir);
    await pedir();
    expect(cabecalhos().has("X-Registrado-Em")).toBe(false);
    await comMomentoDoRegistro(undefined, pedir);
    expect(cabecalhos().has("X-Registrado-Em")).toBe(false);
  });
});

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
