import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const ctxMock = vi.fn();
const listaMock = vi.fn();
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/components/shell/InactivityWatchdog", () => ({ InactivityWatchdog: () => null }));
const aceiteMock = vi.fn();
vi.mock("@/lib/lgpd/aceite", () => ({
  exigirAceiteVigente: (...a: unknown[]) => aceiteMock(...a),
}));
vi.mock("@/lib/platform/queries", () => ({
  getPlatformContexto: () => ctxMock(),
  listClientesAtivos: () => listaMock(),
}));
vi.mock("@/components/shell/ClienteSwitcher", () => ({
  ClienteSwitcher: (p: { ativo: { nome: string } }) => <div data-testid="seletor">Cliente: {p.ativo.nome}</div>,
}));

const corMock = vi.fn();
vi.mock("@/lib/obra/marca_queries", () => ({ carregarCorDoCliente: () => corMock() }));

import ObrasLayout from "../layout";

describe("layout (obras) — seletor de cliente do Master (T-209b)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    corMock.mockResolvedValue(null);
  });

  it("pinta a tela com a cor do cliente", async () => {
    ctxMock.mockResolvedValue({ isPlatformAdmin: false });
    corMock.mockResolvedValue("#064B63");
    const { container } = render(await ObrasLayout({ children: <p>conteúdo</p> }));
    expect(container.querySelector("style[data-acento-cliente]")!.textContent).toContain("--accent-700:6 75 99;");
  });

  it("Master Admin vê o seletor acima do conteúdo", async () => {
    ctxMock.mockResolvedValue({
      isPlatformAdmin: true,
      origem: { id: "o", nome: "VDC" },
      ativo: { id: "c", nome: "Concessionária Exemplo" },
      assumindo: true,
    });
    listaMock.mockResolvedValue([{ id: "c", nome: "Concessionária Exemplo" }]);
    render(await ObrasLayout({ children: <p>conteúdo</p> }));
    expect(screen.getByTestId("seletor")).toHaveTextContent("Cliente: Concessionária Exemplo");
    expect(screen.getByText("conteúdo")).toBeInTheDocument();
  });

  it("T-259: confere o aceite dos Termos do usuário (Master passa como platform admin)", async () => {
    ctxMock.mockResolvedValue({ isPlatformAdmin: false });
    render(await ObrasLayout({ children: <p>conteúdo</p> }));
    expect(aceiteMock).toHaveBeenCalledWith("u1", false);
  });

  it("usuário comum não vê seletor e nem lista clientes", async () => {
    ctxMock.mockResolvedValue({ isPlatformAdmin: false });
    render(await ObrasLayout({ children: <p>conteúdo</p> }));
    expect(screen.queryByTestId("seletor")).toBeNull();
    expect(listaMock).not.toHaveBeenCalled();
  });

  it("sem contexto (sem app_user) renderiza só o conteúdo", async () => {
    ctxMock.mockResolvedValue(null);
    render(await ObrasLayout({ children: <p>conteúdo</p> }));
    expect(screen.queryByTestId("seletor")).toBeNull();
    expect(screen.getByText("conteúdo")).toBeInTheDocument();
  });

  // Defeito de produção 2026-11-16: a faixa do Master somava à altura dos
  // painéis (que fixavam 100dvh) e a página passava da tela. O layout é o dono
  // da altura da tela; faixa e conteúdo dividem essa altura.
  it("faixa e conteúdo dividem uma única altura de tela", async () => {
    ctxMock.mockResolvedValue({
      isPlatformAdmin: true,
      origem: { id: "o", nome: "VDC" },
      ativo: { id: "c", nome: "Concessionária Exemplo" },
      assumindo: true,
    });
    listaMock.mockResolvedValue([{ id: "c", nome: "Concessionária Exemplo" }]);
    render(await ObrasLayout({ children: <p>conteúdo</p> }));
    const area = screen.getByTestId("obras-conteudo");
    const tela = area.parentElement as HTMLElement;
    expect(tela).toHaveClass("flex", "flex-col", "h-dvh");
    expect(tela).toContainElement(screen.getByTestId("seletor"));
    expect(area).toHaveClass("flex-1", "min-h-0", "overflow-y-auto");
    expect(area).toContainElement(screen.getByText("conteúdo"));
  });

  it.each([
    "components/obras/EscolhaObraPainel.tsx",
    "components/obras/PainelGeral.tsx",
    "app/(obras)/clientes/EscolhaCliente.tsx",
  ])("%s não fixa a altura da tela por conta própria", (arquivo) => {
    const fonte = readFileSync(resolve(process.cwd(), arquivo), "utf8");
    expect(fonte).not.toMatch(/100dvh|min-h-screen|h-screen/);
  });
});
