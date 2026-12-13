import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  headers: new Map<string, string>(),
  sqlCalls: [] as unknown[][],
  estourou: [] as boolean[],
  sqlThrows: null as Error | null,
  memoria: vi.fn().mockReturnValue(false),
  warn: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => ({ get: (k: string) => m.headers.get(k.toLowerCase()) ?? null }),
}));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => async (_s: TemplateStringsArray, ...values: unknown[]) => {
    m.sqlCalls.push(values);
    if (m.sqlThrows) throw m.sqlThrows;
    return [{ estourou: m.estourou.shift() ?? false }];
  },
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: m.warn } }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: m.memoria }));

import { ipDoCliente, tentativaBloqueada } from "../tentativas";

beforeEach(() => {
  m.headers.clear();
  m.sqlCalls.length = 0;
  m.estourou = [];
  m.sqlThrows = null;
  m.memoria.mockClear().mockReturnValue(false);
  m.warn.mockClear();
});

describe("ipDoCliente (C-01)", () => {
  it("usa o CF-Connecting-IP, que o Cloudflare grava por cima do que o cliente manda", async () => {
    m.headers.set("cf-connecting-ip", "200.1.1.1");
    m.headers.set("x-forwarded-for", "6.6.6.6, 10.0.0.1");
    expect(await ipDoCliente()).toBe("200.1.1.1");
  });

  it("sem Cloudflare: último salto do X-Forwarded-For (o primeiro o cliente forja)", async () => {
    m.headers.set("x-forwarded-for", "6.6.6.6, 201.2.2.2");
    expect(await ipDoCliente()).toBe("201.2.2.2");
  });

  it("sem cabeçalho: valor fixo, não quebra", async () => {
    expect(await ipDoCliente()).toBe("desconhecido");
  });
});

describe("tentativaBloqueada (C-01, C-03)", () => {
  const regras = [
    { chave: "login:a@x.com", limite: 10, janelaS: 60 },
    { chave: "login-ip:1.2.3.4", limite: 30, janelaS: 60 },
  ];

  it("conta TODAS as regras no banco, mesmo quando a primeira já estourou", async () => {
    m.estourou = [true, false];
    expect(await tentativaBloqueada(regras)).toBe(true);
    expect(m.sqlCalls).toEqual([
      ["login:a@x.com", 10, 60],
      ["login-ip:1.2.3.4", 30, 60],
    ]);
  });

  it("nenhuma regra estourou: libera", async () => {
    expect(await tentativaBloqueada(regras)).toBe(false);
  });

  it("banco fora do ar: cai no limite em memória em vez de liberar tudo", async () => {
    m.sqlThrows = new Error("db");
    m.memoria.mockReturnValueOnce(false).mockReturnValueOnce(true);
    expect(await tentativaBloqueada(regras)).toBe(true);
    expect(m.memoria).toHaveBeenCalledWith("login:a@x.com", 10, 60_000);
    expect(m.memoria).toHaveBeenCalledWith("login-ip:1.2.3.4", 30, 60_000);
  });

  // T-273, DECISÃO-108: IP só vai ao log quando o limite por IP bloqueia; nunca e-mail.
  describe("log do IP no bloqueio (T-273, DECISÃO-108)", () => {
    const comIp = [
      { chave: "login:a@x.com", limite: 10, janelaS: 60 },
      { chave: "login-ip:1.2.3.4", limite: 30, janelaS: 60, ip: "1.2.3.4" },
      { chave: "login-global", limite: 300, janelaS: 60, soAlarme: true },
    ];

    it("por IP bloqueou: um warn com ip e limite, sem e-mail", async () => {
      m.estourou = [false, true, false];
      expect(await tentativaBloqueada(comIp)).toBe(true);
      expect(m.warn).toHaveBeenCalledTimes(1);
      expect(m.warn.mock.calls[0][0]).toEqual({ ip: "1.2.3.4", limite: 30, janelaS: 60 });
      expect(JSON.stringify(m.warn.mock.calls[0])).not.toContain("a@x.com");
    });

    it("por e-mail bloqueou: não loga IP", async () => {
      m.estourou = [true, false, false];
      expect(await tentativaBloqueada(comIp)).toBe(true);
      expect(m.warn).not.toHaveBeenCalled();
    });

    it("global soAlarme continua igual: um warn da global, sem ip", async () => {
      m.estourou = [false, false, true];
      expect(await tentativaBloqueada(comIp)).toBe(false);
      expect(m.warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(m.warn.mock.calls[0])).toContain("login-global");
      expect(JSON.stringify(m.warn.mock.calls[0])).not.toContain("1.2.3.4");
    });

    it("banco fora do ar: por IP bloqueou na memória loga o ip (e só ele)", async () => {
      m.sqlThrows = new Error("db");
      m.memoria.mockImplementation((chave: string) => chave.startsWith("login-ip:"));
      expect(await tentativaBloqueada(comIp)).toBe(true);
      const logs = m.warn.mock.calls.filter((c) => (c[0] as { ip?: string })?.ip);
      expect(logs).toHaveLength(1);
      expect(logs[0][0]).toEqual({ ip: "1.2.3.4", limite: 30, janelaS: 60 });
      expect(JSON.stringify(m.warn.mock.calls)).not.toContain("a@x.com");
    });

    it("banco fora do ar: por e-mail bloqueou na memória não loga ip", async () => {
      m.sqlThrows = new Error("db");
      m.memoria.mockImplementation((chave: string) => chave.startsWith("login:"));
      expect(await tentativaBloqueada(comIp)).toBe(true);
      expect(m.warn.mock.calls.some((c) => (c[0] as { ip?: string })?.ip)).toBe(false);
    });
  });

  // T-273 S-79 (DECISÃO-107): o limite global só alarma, não bloqueia.
  describe("regra soAlarme (T-273)", () => {
    const comGlobal = [
      ...regras,
      { chave: "login-global", limite: 300, janelaS: 60, soAlarme: true },
    ];

    it("global estourou sozinha: conta, avisa e NÃO bloqueia", async () => {
      m.estourou = [false, false, true];
      expect(await tentativaBloqueada(comGlobal)).toBe(false);
      expect(m.sqlCalls).toContainEqual(["login-global", 300, 60]);
      expect(m.warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(m.warn.mock.calls[0])).toContain("login-global");
      expect(JSON.stringify(m.warn.mock.calls[0])).not.toContain("a@x.com");
    });

    it("por e-mail estourou com global presente: continua bloqueando", async () => {
      m.estourou = [true, false, false];
      expect(await tentativaBloqueada(comGlobal)).toBe(true);
      expect(m.warn).not.toHaveBeenCalled();
    });

    it("por IP estourou com global presente: continua bloqueando", async () => {
      m.estourou = [false, true, false];
      expect(await tentativaBloqueada(comGlobal)).toBe(true);
    });

    it("banco fora do ar: global estourou sozinha na memória não bloqueia, mas avisa", async () => {
      m.sqlThrows = new Error("db");
      m.memoria.mockImplementation((chave: string) => chave === "login-global");
      expect(await tentativaBloqueada(comGlobal)).toBe(false);
      expect(m.memoria).toHaveBeenCalledWith("login-global", 300, 60_000);
      expect(m.warn.mock.calls.some((c) => JSON.stringify(c).includes("login-global"))).toBe(true);
    });

    it("banco fora do ar: por IP estourou na memória bloqueia", async () => {
      m.sqlThrows = new Error("db");
      m.memoria.mockImplementation((chave: string) => chave.startsWith("login-ip:"));
      expect(await tentativaBloqueada(comGlobal)).toBe(true);
    });
  });
});
