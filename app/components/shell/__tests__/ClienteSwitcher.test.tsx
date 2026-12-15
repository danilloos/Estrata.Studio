import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";

const trocarMock = vi.fn();
const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("@/lib/platform/actions", () => ({
  trocarClienteAction: (...a: unknown[]) => trocarMock(...a),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock, refresh: refreshMock }),
}));

import { ClienteSwitcher } from "../ClienteSwitcher";

const base = {
  origem: { id: "o", nome: "VDC Engenharia" },
  ativo: { id: "c", nome: "Concessionária Exemplo" },
  assumindo: true,
  clientes: [
    { id: "c", nome: "Concessionária Exemplo" },
    { id: "o", nome: "VDC Engenharia" },
  ],
};

describe("ClienteSwitcher (T-209)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    trocarMock.mockResolvedValue({ ok: true });
  });

  it("mostra o cliente ativo e o aviso quando assumindo", () => {
    render(<ClienteSwitcher {...base} />);
    expect(screen.getByRole("button", { name: /Cliente: Concessionária Exemplo/ })).toBeInTheDocument();
    expect(screen.getByText(/Você está operando no cliente Concessionária Exemplo/)).toBeInTheDocument();
  });

  it("T-282: Esc fecha o menu pelo hook de teclado e devolve o foco ao botão; setas movem entre clientes", () => {
    render(<ClienteSwitcher {...base} ativo={base.origem} assumindo={false} />);
    const botao = screen.getByRole("button", { name: /Cliente: VDC Engenharia/ });
    fireEvent.click(botao);
    const itens = screen.getAllByRole("menuitem");
    expect(itens[0]).toHaveFocus();
    fireEvent.keyDown(itens[0], { key: "ArrowDown" });
    expect(itens[1]).toHaveFocus();
    fireEvent.keyDown(itens[1], { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(botao).toHaveFocus();
  });

  it("sem cliente assumido não mostra aviso nem 'voltar'", () => {
    render(<ClienteSwitcher {...base} ativo={base.origem} assumindo={false} />);
    expect(screen.queryByText(/Você está operando/)).toBeNull();
    expect(screen.queryByRole("button", { name: /Voltar para/ })).toBeNull();
  });

  it("T-262: escolher outro cliente pede o motivo e só então troca e vai para /obras", async () => {
    render(<ClienteSwitcher {...base} ativo={base.origem} assumindo={false} />);
    fireEvent.click(screen.getByRole("button", { name: /Cliente: VDC Engenharia/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Concessionária Exemplo" }));
    expect(trocarMock).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "implantacao" } });
    fireEvent.click(screen.getByRole("button", { name: "Assumir cliente" }));
    expect(trocarMock).toHaveBeenCalledWith("c", { tipo: "implantacao", texto: undefined });
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/obras"));
  });

  it("T-262: motivo 'Outro' sem texto não troca", () => {
    render(<ClienteSwitcher {...base} ativo={base.origem} assumindo={false} />);
    fireEvent.click(screen.getByRole("button", { name: /Cliente: VDC Engenharia/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Concessionária Exemplo" }));
    fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "outro" } });
    fireEvent.click(screen.getByRole("button", { name: "Assumir cliente" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Descreva o motivo");
    expect(trocarMock).not.toHaveBeenCalled();
  });

  it("T-262: cancelar o diálogo não troca", () => {
    render(<ClienteSwitcher {...base} ativo={base.origem} assumindo={false} />);
    fireEvent.click(screen.getByRole("button", { name: /Cliente: VDC Engenharia/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Concessionária Exemplo" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("button", { name: "Assumir cliente" })).toBeNull();
    expect(trocarMock).not.toHaveBeenCalled();
  });

  it("'Voltar para VDC Engenharia' troca para a origem", async () => {
    render(<ClienteSwitcher {...base} />);
    fireEvent.click(screen.getByRole("button", { name: "Voltar para VDC Engenharia" }));
    expect(trocarMock).toHaveBeenCalledWith("o", undefined);
  });

  it("mostra o erro e não navega quando a troca falha", async () => {
    trocarMock.mockResolvedValueOnce({ ok: false, error: "Tenant inexistente ou inativo." });
    render(<ClienteSwitcher {...base} />);
    fireEvent.click(screen.getByRole("button", { name: "Voltar para VDC Engenharia" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Tenant inexistente ou inativo.");
    expect(pushMock).not.toHaveBeenCalled();
  });

  it("nome longo: botão trunca com reticências, title com o nome inteiro, raiz pode encolher (390 px)", () => {
    const longo = "Concessionária de Rodovias do Planalto Central e Chapadas Reunidas S.A.";
    const { container } = render(
      <ClienteSwitcher {...base} ativo={{ id: "c", nome: longo }} assumindo={false} />
    );
    const botao = screen.getByRole("button", { name: new RegExp(`Cliente: ${longo}`) });
    expect(botao.getAttribute("title")).toBe(`Cliente: ${longo}`);
    expect(botao.className).toContain("truncate");
    expect(botao.className).toContain("max-w-full");
    // 2ª rodada: a raiz passou de `min-w-0` para largura mínima útil (`min-w-[3.5rem]`).
    expect((container.firstChild as HTMLElement).className).toContain("min-w-[3.5rem]");
  });

  it("390 px: largura mínima útil, alvo de 44 px e menu que não passa da borda direita", () => {
    const { container } = render(<ClienteSwitcher {...base} assumindo={false} />);
    expect((container.firstChild as HTMLElement).className).toContain("min-w-[3.5rem]");
    const botao = screen.getByRole("button", { name: /Cliente:/ });
    expect(botao.className).toContain("min-h-11");
    fireEvent.click(botao);
    const menu = screen.getByRole("menu");
    expect(menu.className).toContain("fixed");
    expect(menu.className).toContain("inset-x-2");
    expect(menu.className).toContain("sm:absolute");
  });
});
