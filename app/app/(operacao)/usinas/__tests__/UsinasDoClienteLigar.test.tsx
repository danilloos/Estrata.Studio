import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { UsinasDoClienteLigar } from "../UsinasDoClienteLigar";

const ligarMock = vi.fn();
vi.mock("../actions", () => ({ ligarUsinaAction: (id: string) => ligarMock(id) }));
const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));

const USINAS = [
  { id: "u-1", nome: "Usina Norte", cnpj: null, codigo: "NOR01" },
  { id: "u-2", nome: "Usina Sul", cnpj: null, codigo: null },
];

describe("UsinasDoClienteLigar (T-250)", () => {
  beforeEach(() => {
    ligarMock.mockReset();
    refreshMock.mockReset();
    ligarMock.mockResolvedValue({ ok: true, id: "u-1" });
  });

  it("não renderiza nada sem usina disponível", () => {
    const { container } = render(<UsinasDoClienteLigar usinas={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lista as usinas do cliente com o código", () => {
    render(<UsinasDoClienteLigar usinas={USINAS} />);
    expect(screen.getByText("Usina Norte")).toBeInTheDocument();
    expect(screen.getByText("NOR01")).toBeInTheDocument();
  });

  it("liga a usina escolhida e atualiza a tela", async () => {
    render(<UsinasDoClienteLigar usinas={USINAS} />);
    fireEvent.click(screen.getAllByRole("button", { name: /ligar a esta obra/i })[0]);
    await waitFor(() => expect(ligarMock).toHaveBeenCalledWith("u-1"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("mostra o erro da action e não atualiza", async () => {
    ligarMock.mockResolvedValue({ ok: false, error: "Acesso negado nesta obra." });
    render(<UsinasDoClienteLigar usinas={USINAS} />);
    fireEvent.click(screen.getAllByRole("button", { name: /ligar a esta obra/i })[0]);
    expect(await screen.findByRole("alert")).toHaveTextContent("Acesso negado nesta obra.");
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
