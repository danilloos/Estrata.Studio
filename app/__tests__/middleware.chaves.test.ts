import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Falha na BUSCA das chaves do serviço de login (cache frio ou vencido, serviço fora) é indisponibilidade: não apaga
// cookie e responde a página de indisponibilidade, sem servir nada protegido. Token inválido de verdade segue
// recusado (manda ao login e limpa os cookies). A página de indisponibilidade é HTML autônomo com a marca.
const detalhado = vi.fn();
const jwtMock = vi.fn();
vi.mock("@/lib/neon/session", async () => {
  const real = await vi.importActual<typeof import("@/lib/neon/session")>("@/lib/neon/session");
  return {
    ...real,
    jwtDaSessao: (...a: unknown[]) => jwtMock(...a),
    verificarJwtDetalhado: (...a: unknown[]) => detalhado(...a),
    verificarJwt: async () => null,
  };
});
vi.mock("@/lib/neon/auth-client", () => ({ signOut: () => undefined }));

import { middleware } from "../middleware";
import { NOME_PRODUTO } from "@/lib/brand";

function req(pathname: string, init: { method?: string; headers?: Record<string, string> } = {}): NextRequest {
  return new NextRequest(`http://localhost:3000${pathname}`, {
    method: init.method ?? "GET",
    headers: { cookie: "pc_session=sessao; pc_jwt=velho", ...init.headers },
  });
}

function apagouSessao(res: Response): boolean {
  return res.headers.getSetCookie().some((c) => /^pc_session=;/.test(c) || /^pc_session=.*Max-Age=0/i.test(c) || /^pc_session=.*Expires=Thu, 01 Jan 1970/i.test(c));
}

describe("middleware — chaves do serviço de login indisponíveis", () => {
  beforeEach(() => {
    detalhado.mockReset();
    jwtMock.mockReset().mockResolvedValue({ jwt: "jwt-teste", renovado: false });
  });

  it("página protegida: 503, sem apagar cookie, sem redirecionar ao login", async () => {
    detalhado.mockResolvedValue({ estado: "indisponivel" });
    const res = await middleware(req("/obras"));
    expect(res.status).toBe(503);
    expect(res.headers.get("location")).toBeNull();
    expect(res.headers.get("retry-after")).toBeTruthy();
    expect(res.headers.get("cache-control")).toMatch(/no-store/);
    expect(apagouSessao(res)).toBe(false);
  });

  it("a raiz também responde 503", async () => {
    detalhado.mockResolvedValue({ estado: "indisponivel" });
    const res = await middleware(req("/"));
    expect(res.status).toBe(503);
    expect(apagouSessao(res)).toBe(false);
  });

  it("rota pública (login): segue, sem apagar cookie", async () => {
    detalhado.mockResolvedValue({ estado: "indisponivel" });
    const res = await middleware(req("/login"));
    expect(res.status).toBe(200);
    expect(apagouSessao(res)).toBe(false);
  });

  it("SEGURANÇA: protegida sem conseguir verificar o token nunca serve a página (nem com cookie de sessão)", async () => {
    detalhado.mockResolvedValue({ estado: "indisponivel" });
    for (const caminho of ["/home", "/admin/usuarios", "/lotes/abc", "/obras"]) {
      const res = await middleware(req(caminho));
      expect(res.status, caminho).toBe(503);
    }
  });

  it("token inválido de verdade: protegida manda ao login; no login os cookies são apagados", async () => {
    detalhado.mockResolvedValue({ estado: "invalido" });
    const protegida = await middleware(req("/obras"));
    expect(protegida.status).toBe(307);
    expect(protegida.headers.get("location")).toContain("/login");
    const login = await middleware(req("/login"));
    expect(login.status).toBe(200);
    expect(apagouSessao(login)).toBe(true);
  });

  it("token válido: segue como sempre", async () => {
    detalhado.mockResolvedValue({ estado: "ok", user: { id: "u1", email: null, name: null, emailVerified: true } });
    const res = await middleware(req("/obras"));
    expect(res.status).toBe(200);
  });
});

describe("página de indisponibilidade (503)", () => {
  beforeEach(() => {
    detalhado.mockReset();
    jwtMock.mockReset().mockResolvedValue({ jwt: "jwt-teste", renovado: false });
  });

  it("renovação indisponível (token vencido, login fora) usa a mesma página e o mesmo aviso", async () => {
    jwtMock.mockResolvedValue({ indisponivel: true });
    const res = await middleware(req("/obras"));
    expect(res.status).toBe(503);
    expect(await res.text()).toContain(NOME_PRODUTO);
    expect(res.headers.getSetCookie().some((c) => c.startsWith("estrata_login_indisponivel="))).toBe(true);
  });

  async function pagina() {
    detalhado.mockResolvedValue({ estado: "indisponivel" });
    const res = await middleware(req("/obras"));
    return { res, html: await res.text() };
  }

  it("é HTML com a marca do produto, em português, com o botão 'Tentar de novo'", async () => {
    const { res, html } = await pagina();
    expect(res.headers.get("content-type")).toMatch(/text\/html/);
    expect(html).toMatch(/<html lang="pt-BR"/);
    expect(html).toContain(NOME_PRODUTO);
    expect(html).toContain("O serviço de login está indisponível por instantes.");
    expect(html).toContain("Sua sessão foi mantida");
    expect(html).toMatch(/<a [^>]*href=""[^>]*>\s*Tentar de novo\s*<\/a>/);
  });

  it("é autônomo: nenhum recurso externo nem do próprio site (nada que exija sessão para carregar)", async () => {
    const { html } = await pagina();
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/<script\b/i);
    expect(html).not.toMatch(/\bsrc\s*=/i);
    expect(html).not.toMatch(/url\(\s*['"]?(https?:)?\/\//i);
    expect(html).toMatch(/<style>/);
  });

  it("deixa um aviso curto para o aviso de formulário distinguir queda de sessão expirada", async () => {
    const { res } = await pagina();
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("estrata_login_indisponivel="));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/Max-Age=\d+/i);
    expect(cookie).not.toMatch(/HttpOnly/i); // o navegador (JS) precisa ler
  });

  it("server action durante a queda: mesma resposta 503 com o aviso, sem apagar cookie", async () => {
    detalhado.mockResolvedValue({ estado: "indisponivel" });
    const res = await middleware(req("/obras", { method: "POST", headers: { "next-action": "abc123" } }));
    expect(res.status).toBe(503);
    expect(apagouSessao(res)).toBe(false);
    expect(res.headers.getSetCookie().some((c) => c.startsWith("estrata_login_indisponivel="))).toBe(true);
  });
});
