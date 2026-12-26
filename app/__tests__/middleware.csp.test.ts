import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { ACTIVE_OBRA_COOKIE } from "@/lib/auth-cookie";

/**
 * Cobre a AMARRAÇÃO do nonce de CSP no middleware (T-140) — a política em si
 * (quais diretivas, quais origens) está coberta em `lib/__tests__/csp.test.ts`.
 *
 * O que só este teste pega: que o nonce é gerado por request (não fixo/
 * reaproveitado), que vai tanto no header de resposta `Content-Security-Policy`
 * quanto propagado como header de REQUEST (`x-nonce`, via
 * `NextResponse.next({request:{headers}})` — é o que permite `headers()` no
 * root layout enxergá-lo), e que em dev (fora de produção) nada disso roda.
 */

const signOut = vi.fn().mockResolvedValue({ error: null });



vi.mock("@/lib/neon/session", async () => {
  const real = await vi.importActual<typeof import("@/lib/neon/session")>("@/lib/neon/session");
  return {
    ...real,
    // §Migracao-Neon: a sessão é o cookie pc_session; aqui o "usuário" vem do mock.
    jwtDaSessao: async () => ({ jwt: "jwt-teste", renovado: false }),
    verificarJwtDetalhado: async () => ({ estado: "ok", user: { id: "u1" } }),
  };
});
vi.mock("@/lib/neon/auth-client", () => ({ signOut: (...a: unknown[]) => signOut(...a) }));

const { middleware } = await import("@/middleware");

function req(path: string): NextRequest {
  const r = new NextRequest(`http://localhost:3000${path}`);
  r.cookies.set("pc_session", "sessao");
  // T-207: /home sem obra ativa redireciona para /obras (resposta sem CSP/nonce).
  r.cookies.set(ACTIVE_OBRA_COOKIE, "obra-1");
  return r;
}

/** Next embute o header de request reescrito como `x-middleware-request-<nome>`
 *  na própria resposta — é como `NextResponse.next({request:{headers}})` chega
 *  até o renderer. Ler esse header é a forma pública de verificar propagação. */
function nonceDeRequestHeader(res: Response): string | null {
  return res.headers.get("x-middleware-request-x-nonce");
}

describe("middleware — nonce de CSP (T-140)", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("em produção: seta Content-Security-Policy com nonce no header de resposta", async () => {
    const res = await middleware(req("/home"));
    const csp = res.headers.get("Content-Security-Policy");
    expect(csp).toBeTruthy();
    expect(csp).toMatch(/script-src 'self' 'nonce-[\w-]+' 'strict-dynamic'/);
  });

  it("propaga o MESMO nonce como header de request (x-nonce) para o layout ler via headers()", async () => {
    const res = await middleware(req("/home"));
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    const doCsp = csp.match(/'nonce-([\w-]+)'/)?.[1];
    const doRequestHeader = nonceDeRequestHeader(res);

    expect(doCsp).toBeTruthy();
    expect(doRequestHeader).toBe(doCsp);
  });

  it("gera um nonce DIFERENTE a cada request — reuso quebraria a defesa (nonce previsível)", async () => {
    const res1 = await middleware(req("/home"));
    const res2 = await middleware(req("/home"));
    const n1 = res1.headers.get("Content-Security-Policy")?.match(/'nonce-([\w-]+)'/)?.[1];
    const n2 = res2.headers.get("Content-Security-Policy")?.match(/'nonce-([\w-]+)'/)?.[1];
    expect(n1).toBeTruthy();
    expect(n1).not.toBe(n2);
  });

  // 0227 (M3): o layout de (operacao) lê o caminho para restringir o laboratório às telas de ficha.
  it("propaga o caminho como header de request (x-pathname) e sobrescreve o que o cliente mandou", async () => {
    const r = req("/fichas/abc?x=1");
    r.headers.set("x-pathname", "/fichas");
    const res = await middleware(r);
    expect(res.headers.get("x-middleware-request-x-pathname")).toBe("/fichas/abc");
  });

  it("fora de produção: não seta CSP (dev precisa de unsafe-eval pro HMR)", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const res = await middleware(req("/home"));
    expect(res.headers.get("Content-Security-Policy")).toBeNull();
  });
});
