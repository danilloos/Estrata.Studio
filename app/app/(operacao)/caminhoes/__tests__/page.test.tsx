import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({
  podeCadastrarCaminhao: vi.fn(),
  listCaminhoes: vi.fn(),
  listEmpreiteirasHabilitadas: vi.fn(),
  getActiveObraId: vi.fn(),
  cadastros: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "u" }),
  getActiveObraId: h.getActiveObraId,
  podeCadastrarCaminhao: h.podeCadastrarCaminhao,
  podeVerMotorista: async () => true,
}));
vi.mock("@/lib/caminhao/queries", () => ({
  listCaminhoes: h.listCaminhoes,
  listEmpreiteirasHabilitadas: h.listEmpreiteirasHabilitadas,
}));
vi.mock("../CaminhaoListagem", () => ({ CaminhaoListagem: (p: { podeCadastrar: boolean }) => <div data-testid="lista">{String(p.podeCadastrar)}</div> }));
vi.mock("@/components/ui/CadastroFlutuante", () => ({
  CadastroFlutuante: (p: { ctaLabel: string; somenteEscrita?: boolean; children: React.ReactNode }) => (
    <div data-testid="cadastro" data-somente-escrita={String(p.somenteEscrita)}>{p.ctaLabel}{p.children}</div>
  ),
}));
vi.mock("@/components/caminhao/CaminhaoFormPanel", () => ({ CaminhaoFormPanel: () => <div data-testid="form" /> }));

vi.mock("@/lib/cadastro/pendentes", () => ({ cadastrosPendentes: h.cadastros }));

import CaminhoesPage from "../page";

beforeEach(() => {
  vi.clearAllMocks();
  h.getActiveObraId.mockResolvedValue("obra-ativa");
  h.listCaminhoes.mockResolvedValue([]);
  h.listEmpreiteirasHabilitadas.mockResolvedValue([{ id: "e-1", nome: "Alfa" }]);
});

describe("/caminhoes", () => {
  it("sem empreiteira habilitada, quem cadastra lê o que falta; quem não cadastra não", async () => {
    h.cadastros.mockResolvedValue([{ tipo: "sem_empreiteira", itens: [], posso_resolver: false, resolvem: ["Ana"] }]);
    h.listEmpreiteirasHabilitadas.mockResolvedValue([]);
    h.podeCadastrarCaminhao.mockResolvedValue(true);
    const { unmount } = render(await CaminhoesPage());
    expect(h.cadastros).toHaveBeenCalledWith("obra-ativa");
    expect(screen.getByText("Quem resolve: Ana.")).toBeInTheDocument();
    unmount();
    h.podeCadastrarCaminhao.mockResolvedValue(false);
    render(await CaminhoesPage());
    expect(screen.queryByTestId("cadastros-pendentes")).toBeNull();
  });

  it("o select de empreiteira vem só das habilitadas e vigentes da obra ativa", async () => {
    h.podeCadastrarCaminhao.mockResolvedValue(true);
    render(await CaminhoesPage());
    expect(h.listEmpreiteirasHabilitadas).toHaveBeenCalledWith("obra-ativa");
  });

  it("o caminhão é do cliente: sem obra ativa a página abre (não redireciona) e passa null", async () => {
    h.getActiveObraId.mockResolvedValue(null);
    h.podeCadastrarCaminhao.mockResolvedValue(true);
    render(await CaminhoesPage());
    expect(h.listEmpreiteirasHabilitadas).toHaveBeenCalledWith(null);
    expect(screen.getByTestId("lista")).toBeInTheDocument();
  });

  it("quem passa em podeCadastrarCaminhao vê o cadastro (e ele não depende de podeEscrever)", async () => {
    h.podeCadastrarCaminhao.mockResolvedValue(true);
    render(await CaminhoesPage());
    const cad = screen.getByTestId("cadastro");
    expect(cad).toHaveTextContent("+ Novo caminhão");
    expect(cad).toHaveAttribute("data-somente-escrita", "false");
    expect(screen.getByTestId("lista")).toHaveTextContent("true");
  });

  it("quem não passa só lê a lista, sem botão de cadastro", async () => {
    h.podeCadastrarCaminhao.mockResolvedValue(false);
    render(await CaminhoesPage());
    expect(screen.queryByTestId("cadastro")).not.toBeInTheDocument();
    expect(screen.getByTestId("lista")).toHaveTextContent("false");
  });
});
