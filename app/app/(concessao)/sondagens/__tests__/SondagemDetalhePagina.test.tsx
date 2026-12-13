import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";

/**
 * T-281 J2 (DECISÃO-128): a página do furo vale pela concessão do furo e abre sem obra ativa.
 * Escrita (botões e anexos) = `podeEscreverConcessao(projeto do furo)`, nunca a obra do cookie.
 */
const h = vi.hoisted(() => ({
  push: vi.fn(),
  back: vi.fn(),
  cookieObra: vi.fn(),
  projetoDaObra: vi.fn(),
  podeConcessao: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ push: h.push, back: h.back, refresh: vi.fn() }),
  usePathname: () => "/sondagens/s1",
}));
vi.mock("@/lib/auth", () => ({
  autorizar: async () => ({ userId: "u1", tenantId: "t1", isTenantAdmin: false, isPlatformAdmin: false }),
  podeAdministrar: () => false,
  getActiveObraId: () => h.cookieObra(),
  podeEscreverConcessao: (p: string) => h.podeConcessao(p),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from() {
      const b = { select: () => b, eq: () => b, maybeSingle: () => h.projetoDaObra() };
      return b;
    },
  }),
}));
vi.mock("@/lib/sondagem/queries", () => ({
  getSondagem: async () => FURO,
  listSondagens: async () => ({ ok: true, sondagens: [] }),
  listUnidades: async () => [],
}));
vi.mock("@/lib/sondagem/anexo", () => ({ assinarAnexosSondagem: async () => [] }));
vi.mock("@/lib/sondagem/ensaios", async (orig) => ({
  ...(await orig<typeof import("@/lib/sondagem/ensaios")>()),
  listEnsaiosPorCamadas: async () => ({ porCamada: new Map(), falhou: false }),
}));
vi.mock("@/app/(operacao)/sondagens/actions", () => ({ conferirSondagemAction: vi.fn(), excluirSondagemAction: vi.fn() }));
vi.mock("@/app/(operacao)/sondagens/anexo_actions", () => ({ anexarSondagemAction: vi.fn(), excluirAnexoSondagemAction: vi.fn() }));
vi.mock("@/app/(operacao)/sondagens/exportar", () => ({ ERRO_PNG: "x", exportarPng: vi.fn(), exportarSvg: vi.fn() }));
vi.mock("../[id]/PerfilExportavel", () => ({ PerfilExportavel: () => null }));
// O painel de edição real esconde o botão para o leitor (FormPanel); o dublê faz o mesmo pelo contexto.
vi.mock("@/app/(operacao)/sondagens/SondagemFormPanel", async () => {
  const { usePodeEscrever } = await import("@/lib/hooks/usePodeEscrever");
  return { SondagemFormPanel: () => (usePodeEscrever() ? <button type="button">Editar</button> : null) };
});

const FURO = {
  id: "s1",
  projeto_id: "p-furo",
  codigo: "SP-01",
  tipo: "spt",
  status: "rascunho",
  km: 10,
  rodovia: "BR-116",
  lado: null,
  executora: null,
  latitude: null,
  longitude: null,
  cota_boca_m: null,
  cota_origem: null,
  origem_dado: "campo",
  prof_final_m: 5,
  data_fim: null,
  dados: {},
  anexos: [],
  camadas: [{ id: "c1", prof_de_m: 0, prof_ate_m: 1, descricao: "Argila" }],
  spt: [],
  na: [],
  manobras: [],
  dcp: [],
};

import SondagemDetalhePage from "../[id]/page";
import { proximoCaminhoSeguro } from "@/lib/domain/obra/escolha";

async function abrir(): Promise<ReactNode> {
  return SondagemDetalhePage({ params: Promise.resolve({ id: "s1" }) });
}

beforeEach(() => {
  for (const f of Object.values(h)) f.mockReset();
  h.cookieObra.mockResolvedValue(null);
  h.projetoDaObra.mockResolvedValue({ data: null, error: null });
  h.podeConcessao.mockResolvedValue(true);
  Object.defineProperty(document, "referrer", { value: "", configurable: true });
});

describe("página do furo sem obra ativa", () => {
  it("abre sem cookie de obra; escritor da concessão vê editar, conferir e anexar", async () => {
    render(await abrir());
    expect(h.podeConcessao).toHaveBeenCalledWith("p-furo");
    expect(screen.getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Marcar como conferida" })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "Anexar arquivo" })).toBeInTheDocument();
  });

  it("leitor da concessão não vê nenhum botão de edição nem o envio de anexo", async () => {
    h.podeConcessao.mockResolvedValue(false);
    render(await abrir());
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Marcar como conferida" })).toBeNull();
    expect(screen.queryByRole("form", { name: "Anexar arquivo" })).toBeNull();
  });

  it("obra ativa de OUTRA concessão: a permissão segue a concessão do furo", async () => {
    h.cookieObra.mockResolvedValue("obra-x");
    h.projetoDaObra.mockResolvedValue({ data: { projeto_id: "p-outra" }, error: null });
    render(await abrir());
    expect(h.podeConcessao).toHaveBeenCalledWith("p-furo");
    expect(h.podeConcessao).not.toHaveBeenCalledWith("p-outra");
  });

  it("Voltar sem histórico no app vai ao mapa de materiais com a camada de furos (sem obra)", async () => {
    render(await abrir());
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(h.push).toHaveBeenCalledWith("/obras?vista=materiais&camadas=furos");
  });

  it("Voltar com obra ativa da mesma concessão cai em /sondagens", async () => {
    h.cookieObra.mockResolvedValue("obra-x");
    h.projetoDaObra.mockResolvedValue({ data: { projeto_id: "p-furo" }, error: null });
    render(await abrir());
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(h.push).toHaveBeenCalledWith("/sondagens");
  });

  it("obra ativa de outra concessão: Voltar cai no mapa, não em /sondagens", async () => {
    h.cookieObra.mockResolvedValue("obra-x");
    h.projetoDaObra.mockResolvedValue({ data: { projeto_id: "p-outra" }, error: null });
    render(await abrir());
    fireEvent.click(screen.getByRole("button", { name: /Voltar/ }));
    expect(h.push).toHaveBeenCalledWith("/obras?vista=materiais&camadas=furos");
  });

  it("registrar ensaio sem obra da concessão leva à escolha de obra e volta ao /ensaios", async () => {
    render(await abrir());
    const link = screen.getByRole("link", { name: "Registrar ensaio (escolha a obra)" });
    const href = link.getAttribute("href") ?? "";
    expect(href.startsWith("/obras?next=")).toBe(true);
    const next = new URL(href, "http://x").searchParams.get("next");
    expect(next).toMatch(/^\/ensaios\?action=addEnsaio&ref_tipo=sondagem_camada&ref_id=c1/);
    expect(proximoCaminhoSeguro(next)).toBe(next);
  });

  it("registrar ensaio com obra da mesma concessão segue direto para /ensaios", async () => {
    h.cookieObra.mockResolvedValue("obra-x");
    h.projetoDaObra.mockResolvedValue({ data: { projeto_id: "p-furo" }, error: null });
    render(await abrir());
    const link = screen.getByRole("link", { name: "Registrar ensaio" });
    expect(link.getAttribute("href")).toMatch(/^\/ensaios\?action=addEnsaio/);
  });
});
