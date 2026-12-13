import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

/** T-281 G: bloco "Acessos desta obra" e aviso "Este acesso faz parte da obra …" na home. */
const h = vi.hoisted(() => ({
  obraAtiva: "o1" as string | null,
  acessos: { acessos: [], principal: null } as {
    acessos: { id: string; nome: string; km: string | null; provisoria?: boolean }[];
    principal: { id: string; nome: string } | null;
    pacote?: { rotulo: string; codigo: string; irmaos: { id: string; nome: string; km: string | null; provisoria?: boolean }[] } | null;
    provisoria?: boolean;
  },
}));

vi.mock("@/lib/auth", () => ({ getActiveObraId: async () => h.obraAtiva }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { nome: "Obra 1" } }) }) }) }),
  }),
}));
vi.mock("@/lib/home/queries", () => ({
  getHomeKpis: async () => ({}),
  getHomeCadeia: async () => [],
  getHomeAlertas: async () => [],
  getHomeTrechos: async () => [],
  getHomeAcessos: async () => h.acessos,
}));
vi.mock("@/lib/mapas/queries", () => ({ getObraNc: async () => null }));
vi.mock("@/lib/tarefa/queries", () => ({ countTarefasAtivasUsuario: async () => 0 }));
vi.mock("@/components/home/HomeMapFirst", () => ({ HomeMapFirst: () => <div data-testid="home-map-first" /> }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn() }));

import HomePage from "../page";

async function renderizar() {
  render(await HomePage());
}

beforeEach(() => {
  h.obraAtiva = "o1";
  h.acessos = { acessos: [], principal: null };
});

describe("/home — acessos (T-281 G)", () => {
  it("obra principal com acessos: mostra o bloco 'Acessos desta obra'", async () => {
    h.acessos = { acessos: [{ id: "a1", nome: "Acesso Norte", km: null }], principal: null };
    await renderizar();
    expect(screen.getByRole("heading", { name: "Acessos desta obra" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir Acesso Norte" })).toBeInTheDocument();
    expect(screen.queryByText(/Este acesso faz parte/)).toBeNull();
    expect(screen.getByTestId("home-map-first")).toBeInTheDocument();
  });

  it("obra sem acessos: nem bloco nem aviso", async () => {
    await renderizar();
    expect(screen.queryByRole("heading", { name: "Acessos desta obra" })).toBeNull();
    expect(screen.queryByText(/Este acesso faz parte/)).toBeNull();
  });

  it("obra que é um acesso: mostra o aviso com a principal e o botão de voltar", async () => {
    h.acessos = { acessos: [], principal: { id: "o9", nome: "Obra Principal" } };
    await renderizar();
    expect(screen.getByText("Este acesso faz parte da obra Obra Principal.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voltar para a obra principal" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Acessos desta obra" })).toBeNull();
  });

  it("T-282 acesso do pacote: aviso do pacote e a lista 'Outros acessos do TH20'", async () => {
    h.acessos = {
      acessos: [],
      principal: null,
      provisoria: true,
      pacote: { rotulo: "Acessos do TH20", codigo: "TH20", irmaos: [{ id: "p1", nome: "Acesso Leste", km: null, provisoria: true }] },
    };
    await renderizar();
    expect(screen.getByText("Este acesso faz parte dos Acessos do TH20. Os lançamentos ficam em cada acesso.")).toBeInTheDocument();
    expect(screen.getAllByText(/Localização provisória/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Localização provisória: pode mudar depois do estudo de tráfego.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Outros acessos do TH20" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir Acesso Leste" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Voltar para a obra principal" })).toBeNull();
  });

  it("T-282 acesso do pacote sozinho e confirmado: aviso sem a linha de provisória e sem lista", async () => {
    h.acessos = { acessos: [], principal: null, provisoria: false, pacote: { rotulo: "Acessos do TH20", codigo: "TH20", irmaos: [] } };
    await renderizar();
    expect(screen.getByText(/Este acesso faz parte dos Acessos do TH20/)).toBeInTheDocument();
    expect(screen.queryByText(/Localização provisória/)).toBeNull();
    expect(screen.queryByRole("heading", { name: /Outros acessos/ })).toBeNull();
  });

  it("T-282 acesso com principal e provisório: aviso de antes mais a linha de provisória", async () => {
    h.acessos = { acessos: [], principal: { id: "o9", nome: "Obra Principal" }, provisoria: true };
    await renderizar();
    expect(screen.getByText("Este acesso faz parte da obra Obra Principal.")).toBeInTheDocument();
    expect(screen.getByText("Localização provisória: pode mudar depois do estudo de tráfego.")).toBeInTheDocument();
  });

  it("T-282 obra principal: a etiqueta 'Localização provisória' aparece só na linha provisória", async () => {
    h.acessos = {
      acessos: [{ id: "a1", nome: "Acesso Norte", km: null, provisoria: true }, { id: "a2", nome: "Acesso Sul", km: null, provisoria: false }],
      principal: null,
      provisoria: false,
    };
    await renderizar();
    expect(screen.getAllByText("Localização provisória")).toHaveLength(1);
  });

  it("sem obra ativa: nada de acessos", async () => {
    h.obraAtiva = null;
    await renderizar();
    expect(screen.getByText("Selecione uma obra para ver o resumo consolidado.")).toBeInTheDocument();
  });
});
