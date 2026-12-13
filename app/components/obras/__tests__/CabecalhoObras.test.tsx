import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ ordem: [] as string[], podeSair: true }));
vi.mock("@/lib/offline/logout", () => ({
  // sairManual = protege a fila e, se pode, faz o logout (T-262)
  sairManual: vi.fn(async () => { h.ordem.push("offline"); if (h.podeSair) h.ordem.push("logout"); }),
}));

import { CabecalhoObras } from "../CabecalhoObras";

const MARCA = { tenantNome: "Concessionária Exemplo", tenantLogoUrl: null, concessoes: [] };

beforeEach(() => { h.ordem.length = 0; h.podeSair = true; });

describe("CabecalhoObras (T-212)", () => {
  it("título, ações e marca (nome sem logo; imagem com logo)", () => {
    const { unmount } = render(<CabecalhoObras titulo="Escolha a obra" marca={MARCA} concessaoId={null}><a href="/painel">Dashboard geral</a></CabecalhoObras>);
    expect(screen.getByRole("heading", { level: 1, name: "Escolha a obra" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Dashboard geral" })).toBeInTheDocument();
    expect(screen.getByRole("banner")).toHaveTextContent("Concessionária Exemplo");
    unmount();
    render(<CabecalhoObras titulo="X" marca={{ ...MARCA, tenantLogoUrl: "https://x/logo.png" }} concessaoId={null} />);
    expect(screen.getByRole("img", { name: "Concessionária Exemplo" })).toBeInTheDocument();
  });

  it("sem e-mail não há menu da conta", () => {
    render(<CabecalhoObras titulo="X" marca={MARCA} concessaoId={null} />);
    expect(screen.queryByRole("button", { name: /Conta de/ })).toBeNull();
  });

  it("menu da conta: abre, mostra e-mail e Sair; Escape fecha e devolve o foco", () => {
    render(<CabecalhoObras titulo="X" marca={MARCA} concessaoId={null} userEmail="ana@x.com" />);
    const botao = screen.getByRole("button", { name: "Conta de ana@x.com" });
    expect(screen.queryByText("ana@x.com")).toBeNull();
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-expanded", "true");
    const menu = screen.getByRole("menu");
    expect(menu).toHaveTextContent("ana@x.com");
    expect(menu.className).toMatch(/motion-reduce:/);
    expect(within(menu).getByRole("menuitem", { name: "Sair" })).toBeInTheDocument();
    fireEvent.keyDown(menu, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(botao);
  });

  it("menu da conta fecha quando o foco sai com Tab", () => {
    render(<CabecalhoObras titulo="X" marca={MARCA} concessaoId={null} userEmail="ana@x.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Conta de ana@x.com" }));
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Tab" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("Sair limpa os dados offline antes do logout", async () => {
    render(<CabecalhoObras titulo="X" marca={MARCA} concessaoId={null} userEmail="ana@x.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Conta de ana@x.com" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sair" }));
    await waitFor(() => expect(h.ordem).toEqual(["offline", "logout"]));
  });

  it("T-214 B-02: se a pessoa desiste por ter registro não enviado, não sai", async () => {
    h.podeSair = false;
    render(<CabecalhoObras titulo="X" marca={MARCA} concessaoId={null} userEmail="ana@x.com" />);
    fireEvent.click(screen.getByRole("button", { name: "Conta de ana@x.com" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sair" }));
    await waitFor(() => expect(h.ordem).toEqual(["offline"]));
    await new Promise((r) => setTimeout(r, 0));
    expect(h.ordem).not.toContain("logout");
  });

  it("marca à direita a partir de sm; título à esquerda", () => {
    render(<CabecalhoObras titulo="Escolha a obra" marca={MARCA} concessaoId={null} userEmail="ana@x.com" />);
    expect(screen.getByTestId("cabecalho-marca").className).toMatch(/sm:order-2/);
    expect(screen.getByTestId("cabecalho-titulo").className).toMatch(/sm:order-1/);
  });
});
