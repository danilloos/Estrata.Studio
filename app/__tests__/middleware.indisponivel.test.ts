import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Serviço de login indisponível na hora de renovar o token (5xx, tempo esgotado, exceção): não apaga cookie, não trata
// como deslogado e NÃO serve página protegida sem token válido. Recusa de fato (401/403): apaga como sempre.
const jwtDaSessaoMock = vi.fn();
vi.mock("@/lib/neon/session", async () => {
  const real = await vi.importActual<typeof import("@/lib/neon/session")>("@/lib/neon/session");
  return { ...real, jwtDaSessao: (...a: unknown[]) => jwtDaSessaoMock(...a), verificarJwt: async () => null };
});
vi.mock("@/lib/neon/auth-client", () => ({ signOut: () => undefined }));

import { middleware } from "../middleware";

function req(pathname: string): NextRequest {
  return new NextRequest(`http://localhost:3000${pathname}`, {
    headers: { cookie: "pc_session=sessao; pc_jwt=velho" },
  });
}

function apagouSessao(res: Response): boolean {
  return res.headers.getSetCookie().some((c) => /^pc_session=;/.test(c) || /^pc_session=.*Max-Age=0/i.test(c) || /^pc_session=.*Expires=Thu, 01 Jan 1970/i.test(c));
}

describe("middleware — renovação do token com o serviço de login fora do ar", () => {
  beforeEach(() => jwtDaSessaoMock.mockReset());

  it("página protegida: 503 temporário, sem apagar cookie, sem redirecionar ao login", async () => {
    jwtDaSessaoMock.mockResolvedValue({ indisponivel: true });
    const res = await middleware(req("/home"));
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect(res.headers.get("location")).toBeNull();
    expect(apagouSessao(res)).toBe(false);
  });

  it("a raiz também responde 503 (não manda para o login)", async () => {
    jwtDaSessaoMock.mockResolvedValue({ indisponivel: true });
    const res = await middleware(req("/"));
    expect(res.status).toBe(503);
    expect(apagouSessao(res)).toBe(false);
  });

  it("rota pública (login): segue, sem apagar cookie", async () => {
    jwtDaSessaoMock.mockResolvedValue({ indisponivel: true });
    const res = await middleware(req("/login"));
    expect(res.status).toBe(200);
    expect(apagouSessao(res)).toBe(false);
  });

  it("recusa de fato (null): página protegida manda ao login; no login os cookies são apagados, como antes", async () => {
    jwtDaSessaoMock.mockResolvedValue(null);
    const protegida = await middleware(req("/home"));
    expect(protegida.status).toBe(307);
    expect(protegida.headers.get("location")).toContain("/login");
    const login = await middleware(req("/login"));
    expect(login.status).toBe(200);
    expect(apagouSessao(login)).toBe(true);
  });
});
