import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, fireEvent } from "@testing-library/react";

const trocarMock = vi.fn();
const pushMock = vi.fn();

vi.mock("@/lib/platform/actions", () => ({
  trocarClienteAction: (...a: unknown[]) => trocarMock(...a),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: vi.fn() }),
}));

import { EscolhaCliente } from "../EscolhaCliente";

const props = {
  origemId: "o",
  ultimoId: "c",
  clientes: [
    { id: "c", nome: "Concessionária Exemplo", logoUrl: "https://x/116.png", concessoes: [
      { id: "p1", nome: "Concessão Exemplo", logoUrl: "https://x/rota.png" },
      { id: "p2", nome: "Lote 3", logoUrl: null },
    ] },
    { id: "o", nome: "VDC Engenharia", logoUrl: null, concessoes: [] },
    { id: "e", nome: "Cliente Demo", logoUrl: null, concessoes: [] },
  ],
};

describe("EscolhaCliente (T-209, D2)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    trocarMock.mockResolvedValue({ ok: true });
  });

  it("lista a origem primeiro e destaca o último usado", () => {
    render(<EscolhaCliente {...props} />);
    const itens = screen.getAllByRole("button");
    expect(itens[0]).toHaveTextContent("VDC Engenharia");
    const ultimo = itens.find((b) => b.textContent?.includes("Concessionária Exemplo"))!;
    expect(within(ultimo).getByText("Último acesso")).toBeInTheDocument();
  });

  it("clicar entra no cliente e vai para /obras", async () => {
    render(<EscolhaCliente {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Cliente Demo/ }));
    expect(trocarMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Assumir cliente" }));
    expect(trocarMock).toHaveBeenCalledWith("e", { tipo: "suporte_cliente", texto: undefined });
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/obras"));
  });

  it("erro da troca aparece e não navega", async () => {
    trocarMock.mockResolvedValueOnce({ ok: false, error: "Tenant inexistente ou inativo." });
    render(<EscolhaCliente {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /Cliente Demo/ }));
    fireEvent.click(screen.getByRole("button", { name: "Assumir cliente" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("inexistente");
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("T-262: escolher a origem entra direto, sem pedir motivo", async () => {
    render(<EscolhaCliente {...props} />);
    fireEvent.click(screen.getByRole("button", { name: /VDC Engenharia/ }));
    expect(trocarMock).toHaveBeenCalledWith("o", undefined);
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/obras"));
  });

  it("com um cliente só (a origem) ainda mostra o cartão", () => {
    render(
      <EscolhaCliente
        origemId="o"
        ultimoId={null}
        clientes={[{ id: "o", nome: "VDC Engenharia", logoUrl: null, concessoes: [] }]}
      />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});

describe("EscolhaCliente — logomarcas (T-216)", () => {
  it("mostra a logo do cliente e das concessões; sem logo, o nome", () => {
    render(<EscolhaCliente {...props} />);
    const cartao = screen.getAllByRole("button").find((b) => b.textContent?.includes("Lote 3"))!;
    const logo = cartao.querySelector('img[src="https://x/116.png"]')!;
    expect(logo).toHaveAttribute("alt", "");
    expect(within(cartao).getByRole("img", { name: "Concessão Exemplo" })).toBeInTheDocument();
    expect(within(cartao).getByText("Lote 3")).toBeInTheDocument();
    expect(screen.getByText("VDC Engenharia")).toBeInTheDocument();
  });

  it("o nome do cliente aparece uma vez só, com logo ou com logo quebrada", () => {
    render(<EscolhaCliente {...props} />);
    expect(screen.getAllByText("Concessionária Exemplo")).toHaveLength(1);
    expect(screen.queryByRole("img", { name: "Concessionária Exemplo" })).toBeNull();
    fireEvent.error(document.querySelector('img[src="https://x/116.png"]')!);
    expect(document.querySelector('img[src="https://x/116.png"]')).toBeNull();
    expect(screen.getAllByText("Concessionária Exemplo")).toHaveLength(1);
  });

  it("logo que não carrega vira o nome em texto", () => {
    render(<EscolhaCliente {...props} />);
    fireEvent.error(screen.getByRole("img", { name: "Concessão Exemplo" }));
    expect(screen.queryByRole("img", { name: "Concessão Exemplo" })).toBeNull();
    expect(screen.getByText("Concessão Exemplo")).toBeInTheDocument();
  });
});
