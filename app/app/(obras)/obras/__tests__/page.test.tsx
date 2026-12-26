import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactElement } from "react";

const m = vi.hoisted(() => ({
  carregar: vi.fn(),
  niveis: vi.fn(),
  redirect: vi.fn(),
  autorizar: vi.fn(),
  getActiveObraId: vi.fn(),
  getUser: vi.fn(),
  verPainel: vi.fn(),
  pontos: vi.fn(),
}));

vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/obra/escolha_queries", () => ({ carregarObrasParaEscolha: m.carregar, carregarNiveisParaEscolha: m.niveis }));
vi.mock("@/lib/auth", () => ({
  getActiveObraId: m.getActiveObraId,
  autorizar: m.autorizar,
  ehSoLaboratorio: async () => false,
  podeAdministrar: (c: { isTenantAdmin: boolean; isPlatformAdmin: boolean } | null) =>
    Boolean(c && (c.isTenantAdmin || c.isPlatformAdmin)),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ auth: { getUser: m.getUser } }),
}));
vi.mock("@/components/obras/EscolhaObraPainel", () => ({ EscolhaObraPainel: () => null }));
vi.mock("@/lib/obra/pontos_queries", () => ({ carregarPontosMateriais: m.pontos }));
vi.mock("@/lib/obra/marca_queries", () => ({
  carregarMarca: async () => ({ tenantNome: "Concessionária Exemplo", tenantLogoUrl: null, concessoes: [] }),
  podeVerPainel: m.verPainel,
}));

import ObrasPage from "../page";

type Props = {
  nextPath: string; podeConfigurar: boolean; userEmail: string | null;
  obraAtiva: { id: string; projeto_id: string } | null; pontosIniciais?: unknown[] | null;
  podeVerPainel: boolean; marca: { tenantNome: string }; niveis?: unknown;
};

const obra = (role: string) => ({ id: "o1", role, projeto_id: "p1" });

async function render(next?: string, vista?: string) {
  const el = (await ObrasPage({ searchParams: Promise.resolve({ next, vista }) })) as ReactElement<Props>;
  return el.props;
}

beforeEach(() => {
  vi.clearAllMocks();
  m.getUser.mockResolvedValue({ data: { user: { id: "u-ana", email: "ana@x.com" } } });
  m.getActiveObraId.mockResolvedValue(null);
  m.carregar.mockResolvedValue([obra("gestor")]);
  m.niveis.mockResolvedValue({ projetos: [], lotes: [], ths: [] });
  m.redirect.mockImplementation(() => {
    throw new Error("NEXT_REDIRECT");
  });
});

describe("(obras)/obras/page", () => {
  it("sem sessão (null): redireciona para /login?next=/obras", async () => {
    m.carregar.mockResolvedValue(null);

    await expect(render()).rejects.toThrow("NEXT_REDIRECT");
    expect(m.redirect).toHaveBeenCalledWith("/login?next=/obras");
  });

  it("next externo vira /home; next interno é preservado", async () => {
    expect((await render("https://evil.example")).nextPath).toBe("/home");
    expect((await render("/fichas/1")).nextPath).toBe("/fichas/1");
  });

  it("com obras: podeConfigurar só se alguma é admin; não consulta autorizar", async () => {
    expect((await render()).podeConfigurar).toBe(false);
    m.carregar.mockResolvedValue([obra("gestor"), obra("admin")]);
    expect((await render()).podeConfigurar).toBe(true);
    expect(m.autorizar).not.toHaveBeenCalled();
  });

  it("0 obras e admin do tenant: podeConfigurar=true", async () => {
    m.carregar.mockResolvedValue([]);
    m.autorizar.mockResolvedValue({ isTenantAdmin: true, isPlatformAdmin: false });

    expect((await render()).podeConfigurar).toBe(true);
  });

  it("0 obras e não admin: podeConfigurar=false", async () => {
    m.carregar.mockResolvedValue([]);
    m.autorizar.mockResolvedValue({ isTenantAdmin: false, isPlatformAdmin: false });

    expect((await render()).podeConfigurar).toBe(false);
  });

  it("passa e-mail da sessão e obraAtiva (id + concessão)", async () => {
    expect(await render()).toMatchObject({ userEmail: "ana@x.com", userId: "u-ana", obraAtiva: null });
    m.getActiveObraId.mockResolvedValue("o1");
    expect((await render()).obraAtiva).toEqual({ id: "o1", projeto_id: "p1" });
  });

  it("cookie de obra velha/revogada (fora da lista) não conta como obra ativa", async () => {
    m.getActiveObraId.mockResolvedValue("obra-revogada");
    expect((await render()).obraAtiva).toBeNull();
  });

  it("T-212: vista=materiais já carrega os pontos no servidor; padrão não", async () => {
    m.pontos.mockResolvedValue([{ id: "s1" }]);
    expect((await render()).pontosIniciais).toBeUndefined();
    expect(m.pontos).not.toHaveBeenCalled();
    expect((await render(undefined, "materiais")).pontosIniciais).toEqual([{ id: "s1" }]);
  });

  it("T-210: repassa a marca do cliente e a permissão do dashboard geral", async () => {
    m.carregar.mockResolvedValue([obra("operador")]);
    m.verPainel.mockResolvedValue(true);
    const props = await render();
    expect(props.podeVerPainel).toBe(true);
    expect(props.marca.tenantNome).toBe("Concessionária Exemplo");
  });

  it("T-281: lê os níveis das concessões das obras e passa o mesmo objeto ao painel", async () => {
    const niveis = { projetos: [{ id: "p1", rotulo_lote: "Lote" }], lotes: [], ths: [] };
    m.niveis.mockResolvedValue(niveis);
    m.carregar.mockResolvedValue([obra("gestor"), { ...obra("gestor"), id: "o2" }]);
    const props = await render();
    expect(m.niveis).toHaveBeenCalledWith(["p1"]);
    expect(props.niveis).toBe(niveis);
  });
});
