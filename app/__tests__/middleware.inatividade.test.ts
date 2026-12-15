import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  INACTIVITY_TIMEOUT_MS,
  LAST_SEEN_COOKIE,
} from "@/lib/session-timeout";

/**
 * Cobre a AMARRAÇÃO do timeout de inatividade no middleware (T-136) — a regra
 * pura está em `lib/__tests__/session-timeout.test.ts`.
 *
 * O que só este teste pega: que o carimbo é escrito na resposta efetivamente
 * devolvida (inclusive nos ramos de redirect, que são respostas NOVAS — cookie
 * posto em `res` se perderia ali), que o vencimento chama `signOut()` e apaga
 * os cookies de sessão, e que `/api` entra no mesmo gate sem pagar `getUser()`.
 */

const signOut = vi.fn().mockResolvedValue({ error: null });
let usuarioAtual: { id: string } | null = { id: "u1" };



vi.mock("@/lib/neon/session", async () => {
  const real = await vi.importActual<typeof import("@/lib/neon/session")>("@/lib/neon/session");
  return {
    ...real,
    // §Migracao-Neon: a sessão é o cookie pc_session; aqui o "usuário" vem do mock.
    jwtDaSessao: async () => ({ jwt: "jwt-teste", renovado: false }),
    verificarJwtDetalhado: async () => (usuarioAtual ? { estado: "ok", user: usuarioAtual } : { estado: "invalido" }),
  };
});
vi.mock("@/lib/neon/auth-client", () => ({ signOut: (...a: unknown[]) => signOut(...a) }));

const { middleware } = await import("@/middleware");

function req(
  path: string,
  cookies: Record<string, string> = {}
): NextRequest {
  const r = new NextRequest(`http://localhost:3000${path}`);
  r.cookies.set("pc_session", "sessao");
  for (const [nome, valor] of Object.entries(cookies)) {
    r.cookies.set(nome, valor);
  }
  return r;
}

const AGORA = Date.now();
const VENCIDO = String(AGORA - INACTIVITY_TIMEOUT_MS - 60_000);
const FRESCO = String(AGORA - 60_000);

beforeEach(() => {
  signOut.mockClear();
  usuarioAtual = { id: "u1" };
});

describe("middleware — timeout de inatividade", () => {
  it("carimba a atividade em request autenticado", async () => {
    const res = await middleware(req("/home", { pavicycle_obra_id: "o1" }));
    const carimbo = res.cookies.get(LAST_SEEN_COOKIE);
    expect(carimbo).toBeDefined();
    expect(Number(carimbo!.value)).toBeGreaterThanOrEqual(AGORA);
    expect(signOut).not.toHaveBeenCalled();
  });

  it("carimba também nos ramos de redirect (resposta nova, não `res`)", async () => {
    const res = await middleware(
      req("/", { pavicycle_obra_id: "o1", [LAST_SEEN_COOKIE]: FRESCO })
    );
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/home");
    expect(res.cookies.get(LAST_SEEN_COOKIE)).toBeDefined();
  });

  it("carimbo vencido derruba a sessão: signOut + limpeza de cookies + /login?motivo=inatividade", async () => {
    const res = await middleware(
      req("/home", {
        pavicycle_obra_id: "o1",
        pavicycle_cliente_assumido: "c1", // T-209b: cliente assumido do Master, por navegador
        pc_session: "sessao",
        pc_jwt: "jwt",
        "sb-localhost-auth-token": "sobra-do-supabase",
        [LAST_SEEN_COOKIE]: VENCIDO,
      })
    );

    expect(signOut).toHaveBeenCalledOnce();
    expect(res.status).toBe(307);
    const destino = res.headers.get("location") ?? "";
    expect(destino).toContain("/login");
    expect(destino).toContain("motivo=inatividade");

    // Cookie apagado = Set-Cookie com valor vazio (e Max-Age 0).
    const setCookie = res.headers.getSetCookie().join("\n");
    for (const nome of [
      "pc_session",
      "pc_jwt",
      "sb-localhost-auth-token",
      "pavicycle_obra_id",
      "pavicycle_cliente_assumido",
      LAST_SEEN_COOKIE,
    ]) {
      expect(setCookie).toContain(`${nome}=;`);
    }
  });

  it("carimbo vencido numa tela guarda o endereço para voltar depois do login (next)", async () => {
    const res = await middleware(req("/lotes/abc", { pavicycle_obra_id: "o1", [LAST_SEEN_COOKIE]: VENCIDO }));
    const destino = new URL(res.headers.get("location") ?? "", "http://localhost:3000");
    expect(destino.pathname).toBe("/login");
    expect(destino.searchParams.get("motivo")).toBe("inatividade");
    expect(destino.searchParams.get("next")).toBe("/lotes/abc");
  });

  it("F3: o next guarda também os parâmetros do endereço (?aba=1&x=2)", async () => {
    const res = await middleware(req("/fichas/f1?aba=1&x=2", { pavicycle_obra_id: "o1", [LAST_SEEN_COOKIE]: VENCIDO }));
    const destino = new URL(res.headers.get("location") ?? "", "http://localhost:3000");
    expect(destino.searchParams.get("next")).toBe("/fichas/f1?aba=1&x=2");
  });

  it("F3: o next que veio no /login passa por proximoCaminhoSeguro (externo vira /home)", async () => {
    const res = await middleware(
      req("/login?next=%2F%2Fevil.example", { pavicycle_obra_id: "o1", [LAST_SEEN_COOKIE]: VENCIDO }),
    );
    const destino = new URL(res.headers.get("location") ?? "", "http://localhost:3000");
    expect(destino.searchParams.get("next")).toBe("/home");
  });

  it("clicar em 'Entrar de novo' (/login?next=…) com carimbo vencido não perde o next", async () => {
    const res = await middleware(
      req("/login?motivo=inatividade&next=%2Flotes%2Fabc", { pavicycle_obra_id: "o1", [LAST_SEEN_COOKIE]: VENCIDO }),
    );
    const destino = new URL(res.headers.get("location") ?? "", "http://localhost:3000");
    expect(destino.searchParams.get("next")).toBe("/lotes/abc");
  });

  it("server action sem sessão: o middleware responde com redirect ao login, que o Next converte no erro 'unexpected response' que o aviso reconhece", async () => {
    usuarioAtual = null;
    const r = new NextRequest("http://localhost:3000/lotes/abc", { method: "POST", headers: { "next-action": "abc123" } });
    const res = await middleware(r);
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/login");
    // O texto que o cliente do Next lança nesse caso é o que `ehErroSessaoExpirada` reconhece.
    const { ehErroSessaoExpirada } = await import("@/lib/session-timeout");
    expect(ehErroSessaoExpirada(new Error("An unexpected response was received from the server."))).toBe(true);
  });

  it("não carimba nem derruba request anônimo", async () => {
    usuarioAtual = null;
    const res = await middleware(req("/home"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
    expect(res.cookies.get(LAST_SEEN_COOKIE)).toBeUndefined();
    expect(signOut).not.toHaveBeenCalled();
  });

  it("/api com carimbo vencido devolve 401 sem chamar getUser/signOut", async () => {
    const res = await middleware(
      req("/api/jazidas/export", { [LAST_SEEN_COOKIE]: VENCIDO })
    );
    expect(res.status).toBe(401);
    expect(signOut).not.toHaveBeenCalled();
  });

  it("/api com carimbo fresco passa e RENOVA o carimbo", async () => {
    const res = await middleware(
      req("/api/jazidas/export", { [LAST_SEEN_COOKIE]: FRESCO })
    );
    expect(res.status).toBe(200);
    expect(Number(res.cookies.get(LAST_SEEN_COOKIE)!.value)).toBeGreaterThanOrEqual(
      AGORA
    );
  });

  it("/api sem carimbo não CRIA carimbo (request anônimo não ganha sessão)", async () => {
    const res = await middleware(req("/api/jazidas/export"));
    expect(res.status).toBe(200);
    expect(res.cookies.get(LAST_SEEN_COOKIE)).toBeUndefined();
  });
});
