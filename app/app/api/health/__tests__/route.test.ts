/**
 * T-115 — `GET /api/health`.
 *
 * O ponto do endpoint é o caso NEGATIVO: `/login` (o healthCheckPath antigo)
 * respondia 200 com o banco fora do ar, então indisponibilidade de Postgres
 * era invisível para o Render. Um health check que só sabe dizer "sim" não
 * serve para nada — os testes abaixo focam nisso.
 *
 * T-214 C-11: a sonda é anônima e sem limite, então (a) o resultado fica em
 * cache curto no módulo e (b) a checagem usa uma conexão própria de 1 slot,
 * nunca o pool admin compartilhado (máx. 5, serve /admin e rotas de conta).
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

let resultado: unknown;
const conexoes: { opts: Record<string, unknown>; end: ReturnType<typeof vi.fn> }[] = [];
let consultas = 0;
const createAdminClient = vi.fn();

vi.mock("postgres", () => ({
  default: (_url: string, opts: Record<string, unknown>) => {
    const end = vi.fn().mockResolvedValue(undefined);
    conexoes.push({ opts, end });
    const sql = () => {
      consultas += 1;
      return resultado instanceof Error ? Promise.reject(resultado) : Promise.resolve(resultado);
    };
    sql.end = end;
    return sql;
  },
}));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient }));
vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

async function carregar() {
  vi.resetModules();
  return (await import("../route")).GET;
}

beforeEach(() => {
  resultado = [{ health_ping: true }];
  conexoes.length = 0;
  consultas = 0;
  createAdminClient.mockClear();
  process.env.DATABASE_URL_ADMIN = "postgres://u:p@h/db";
  // Só o relógio: timers falsos travariam o import dinâmico do módulo.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("GET /api/health", () => {
  it("200 com `db: up` quando o banco responde", async () => {
    const GET = await carregar();

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.db).toBe("up");
  });

  it("503 quando a consulta falha — NÃO 200", async () => {
    // A regressão que isto trava: um health check que passa com o banco caído
    // é pior que nenhum, porque dá confiança falsa ao orquestrador.
    resultado = new Error("connection refused");
    const GET = await carregar();

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.ok).toBe(false);
    expect(body.db).toBe("down");
  });

  it("503 quando a URL do banco não está configurada", async () => {
    delete process.env.DATABASE_URL_ADMIN;
    delete process.env.NEON_DATABASE_URL;
    const GET = await carregar();

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.db).toBe("unreachable");
  });

  it("nunca é cacheado pelo cliente — sonda precisa do estado de agora", async () => {
    const GET = await carregar();
    const res = await GET();

    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("503 também carrega `Cache-Control: no-store`", async () => {
    resultado = new Error("boom");
    const GET = await carregar();

    const res = await GET();

    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  // T-214 C-11
  it("não usa o pool admin compartilhado", async () => {
    const GET = await carregar();
    await GET();

    expect(createAdminClient).not.toHaveBeenCalled();
    expect(conexoes).toHaveLength(1);
    expect(conexoes[0].opts.max).toBe(1);
  });

  it("chamadas repetidas dentro do TTL reutilizam o resultado (1 consulta só)", async () => {
    const GET = await carregar();

    await GET();
    await GET();
    await GET();

    expect(consultas).toBe(1);
  });

  it("chamadas simultâneas compartilham a mesma consulta", async () => {
    const GET = await carregar();

    await Promise.all([GET(), GET(), GET(), GET()]);

    expect(consultas).toBe(1);
  });

  it("depois do TTL consulta o banco de novo", async () => {
    const GET = await carregar();

    await GET();
    vi.setSystemTime(new Date("2026-01-01T12:01:00Z"));
    await GET();

    expect(consultas).toBe(2);
  });

  it("fecha a conexão ao terminar, com sucesso ou erro", async () => {
    const GET = await carregar();
    await GET();
    expect(conexoes[0].end).toHaveBeenCalled();

    resultado = new Error("boom");
    vi.setSystemTime(new Date("2026-01-01T12:01:00Z"));
    await GET();
    expect(conexoes[1].end).toHaveBeenCalled();
  });

  it("503 em produção sem o endereço público da instalação, sem tocar o banco", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    try {
      const GET = await carregar();
      const res = await GET();
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ ok: false, config: "NEXT_PUBLIC_APP_URL" });
      expect(conexoes).toHaveLength(0);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("200 em produção com o endereço público definido", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.exemplo.com.br");
    try {
      const GET = await carregar();
      expect((await GET()).status).toBe(200);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
