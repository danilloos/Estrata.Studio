import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

/**
 * Middleware tests — T-11.4.
 *
 * Cobertura da inversão blocklist → allowlist:
 *   - Antes: PROTECTED_PREFIXES=["/home","/admin"] deixava /nfe, /lotes,
 *     /ensaios, /pendencias desprotegidos no middleware (só layout).
 *   - Agora: tudo é protegido exceto PUBLIC_PATHS={"/login"}.
 *
 * **T-40.B (2026-08-03):** `/` (raiz) deixou de ser público — middleware
 * redireciona baseado em auth state (deslogado→/login, logado+obra→/home,
 * logado sem obra→/obras, T-207).
 *
 * O acceptance criterion da auditoria é: "curl sem sessão → 307 em todas
 * as rotas de (operacao) PELO middleware".
 */

// ----------------------------------------------------------------------------
// Mock lib/neon/session — controla verificarJwt() para simular sessão.
// ----------------------------------------------------------------------------

const getUserMock = vi.fn();


vi.mock("@/lib/neon/session", async () => {
  const real = await vi.importActual<typeof import("@/lib/neon/session")>("@/lib/neon/session");
  return {
    ...real,
    // §Migracao-Neon: a sessão é o cookie pc_session; aqui o "usuário" vem do mock.
    jwtDaSessao: async () => ({ jwt: "jwt-teste", renovado: false }),
    verificarJwtDetalhado: async () => {
      const u = (await getUserMock())?.data?.user ?? null;
      return u ? { estado: "ok", user: u } : { estado: "invalido" };
    },
  };
});
vi.mock("@/lib/neon/auth-client", () => ({ signOut: (...a: unknown[]) => undefined }));

// Importar DEPOIS do mock.
import { middleware } from "../middleware";

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function buildReq(pathname: string, opts?: { cookie?: string }): NextRequest {
  const url = `http://localhost:3000${pathname}`;
  const headers = new Headers();
  // Todo request carrega o cookie de sessão; quem decide se há usuário é o
  // getUserMock (via verificarJwt mockado) — §Migracao-Neon.
  headers.set("cookie", ["pc_session=s", opts?.cookie].filter(Boolean).join("; "));
  return new NextRequest(url, {
    method: "GET",
    headers,
  });
}

describe("middleware — allowlist (T-11.4)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: null } });
    vi.stubEnv("NODE_ENV", "development");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  // ------------------------------------------------------------------------
  // (a) Inversão: rotas (operacao) agora protegidas pelo middleware
  // ------------------------------------------------------------------------

  it("/nfe sem sessão → 307 redirect para /login?next=/nfe", async () => {
    const res = await middleware(buildReq("/nfe"));

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/login");
    expect(location).toContain("next=%2Fnfe"); // pathname encoded
  });

  it("/lotes sem sessão → 307 (outra rota operacional)", async () => {
    const res = await middleware(buildReq("/lotes"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/login");
  });

  it("/ensaios sem sessão → 307", async () => {
    const res = await middleware(buildReq("/ensaios"));

    expect(res.status).toBe(307);
  });

  it("/pendencias sem sessão → 307", async () => {
    const res = await middleware(buildReq("/pendencias"));

    expect(res.status).toBe(307);
  });

  it("/home sem sessão → 307 (continua protegido, como antes)", async () => {
    const res = await middleware(buildReq("/home"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("next=%2Fhome");
  });

  it("/admin sem sessão → 307 (continua protegido, como antes)", async () => {
    const res = await middleware(buildReq("/admin"));

    expect(res.status).toBe(307);
  });

  it("/nfe/550e8400 sem sessão → 307 (rota dinâmica também)", async () => {
    const res = await middleware(buildReq("/nfe/550e8400-e29b-41d4"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("next=");
  });

  // ------------------------------------------------------------------------
  // Raiz ("/") nunca renderiza — middleware redireciona (T-40.B)
  // ------------------------------------------------------------------------

  it("/ sem sessão → 307 redirect para /login", async () => {
    const res = await middleware(buildReq("/"));

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/login");
    // não propaga query string quando deslogado
    expect(location).not.toContain("stage=picker");
  });

  it("/ com sessão + obra no cookie → 307 redirect para /home", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(
      buildReq("/", { cookie: "pavicycle_obra_id=obra-1" })
    );

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/home");
    expect(location).not.toContain("stage=picker");
  });

  it("/ com sessão sem obra → 307 redirect para /obras", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(buildReq("/"));

    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location") ?? "");
    expect(location.pathname).toBe("/obras");
    expect(location.search).toBe("");
  });

  // ------------------------------------------------------------------------
  // Rotas públicas continuam acessíveis sem sessão
  // ------------------------------------------------------------------------

  it("/login sem sessão → passa direto (público)", async () => {
    const res = await middleware(buildReq("/login"));

    expect(res.status).toBe(200);
  });

  // Recuperação de senha (2026-08-20): a 2ª rota estabelece sessão só no
  // browser (token no fragmento da URL, nunca chega ao servidor) — sem
  // ficar pública, o middleware bloquearia o carregamento inicial da
  // página antes do client JS ter a chance de rodar.
  it("/recuperar-senha sem sessão → passa direto (público)", async () => {
    const res = await middleware(buildReq("/recuperar-senha"));

    expect(res.status).toBe(200);
  });

  it("/recuperar-senha/nova sem sessão → passa direto (público)", async () => {
    const res = await middleware(buildReq("/recuperar-senha/nova"));

    expect(res.status).toBe(200);
  });

  // T-181: restaurar conta cancelada — quem restaura não tem sessão.
  it("/restaurar-conta sem sessão → passa direto (público)", async () => {
    const res = await middleware(buildReq("/restaurar-conta"));

    expect(res.status).toBe(200);
  });

  it("/restaurar-conta/nova sem sessão → passa direto (público)", async () => {
    const res = await middleware(buildReq("/restaurar-conta/nova"));

    expect(res.status).toBe(200);
  });

  it("/c e /c/<código> (ticket da carga, T-250) sem sessão → passam direto (público)", async () => {
    expect((await middleware(buildReq("/c"))).status).toBe(200);
    expect((await middleware(buildReq("/c/K7M2-Q9T6"))).status).toBe(200);
  });

  it("/caminhoes e /cx sem sessão continuam protegidos (o prefixo é só /c/)", async () => {
    expect((await middleware(buildReq("/caminhoes"))).status).toBe(307);
    expect((await middleware(buildReq("/cx"))).status).toBe(307);
  });

  // ------------------------------------------------------------------------
  // Com sessão ativa — passa direto em rotas protegidas
  // ------------------------------------------------------------------------

  it("/nfe com sessão → passa direto (não redireciona)", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(buildReq("/nfe"));

    expect(res.status).toBe(200);
  });

  // ------------------------------------------------------------------------
  // Logado em /login — decide estágio
  // ------------------------------------------------------------------------

  it("/login com sessão + obra no cookie → redirect /home", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(
      buildReq("/login", { cookie: "pavicycle_obra_id=obra-1" })
    );

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/home");
  });

  it("/login com sessão + sem obra → redirect /obras", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(buildReq("/login"));

    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location") ?? "");
    expect(location.pathname).toBe("/obras");
    expect(location.search).toBe("");
  });

  it("/login?next=/fichas com sessão + sem obra → /obras?next=%2Ffichas", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(buildReq("/login?next=/fichas"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/obras?next=%2Ffichas");
  });

  it("/login?stage=picker com sessão + obra → redirect /obras", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(
      buildReq("/login?stage=picker", { cookie: "pavicycle_obra_id=obra-1" })
    );

    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location") ?? "").pathname).toBe("/obras");
  });

  it("/home com sessão sem obra → redirect /obras (sem next)", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(buildReq("/home?x=1"));

    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/obras");
  });

  it("/home com sessão e obra → passa direto", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(buildReq("/home", { cookie: "pavicycle_obra_id=obra-1" }));

    expect(res.status).toBe(200);
  });

  it("/fichas com sessão sem obra → passa direto (inalterado; o layout cuida)", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(buildReq("/fichas"));

    expect(res.status).toBe(200);
  });

  it("/obras com sessão sem obra → passa direto", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });

    const res = await middleware(buildReq("/obras"));

    expect(res.status).toBe(200);
  });

  it("/obras sem sessão → /login?next=/obras (não é pública)", async () => {
    const res = await middleware(buildReq("/obras"));

    expect(res.status).toBe(307);
    const location = new URL(res.headers.get("location") ?? "");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/obras");
  });

  // ------------------------------------------------------------------------
  // Estáticos são bypassed (sem query Supabase)
  // ------------------------------------------------------------------------

  it("/_next/static/chunk.js → bypass sem chamar Supabase", async () => {
    const res = await middleware(buildReq("/_next/static/chunks/app.js"));

    expect(res.status).toBe(200);
    expect(getUserMock).not.toHaveBeenCalled();
  });

  it("/favicon.ico → bypass sem chamar Supabase", async () => {
    const res = await middleware(buildReq("/favicon.ico"));

    expect(res.status).toBe(200);
    expect(getUserMock).not.toHaveBeenCalled();
  });

  it("/brand/logo.png → bypass (asset com extensão)", async () => {
    const res = await middleware(buildReq("/brand/logo.png"));

    expect(res.status).toBe(200);
    expect(getUserMock).not.toHaveBeenCalled();
  });

  it("produção COM env vars → funciona normalmente", async () => {
    vi.stubEnv("NODE_ENV", "production");
    // env vars já stubbed no beforeEach

    const res = await middleware(buildReq("/nfe"));

    expect(res.status).toBe(307); // sem sessão → redirect
    expect(getUserMock).toHaveBeenCalledTimes(1);
  });
});
