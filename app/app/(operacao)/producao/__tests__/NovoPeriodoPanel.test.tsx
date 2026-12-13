import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NovoPeriodoPanel } from "../NovoPeriodoPanel";

const criarPeriodoMedicaoActionMock = vi.fn();
vi.mock("../actions", () => ({
  criarPeriodoMedicaoAction: (input: unknown) =>
    criarPeriodoMedicaoActionMock(input),
}));

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

const EMPREITEIRAS = [
  { id: "33333333-3333-3333-3333-333333333333", nome: "Construtora ABC" },
  { id: "44444444-4444-4444-4444-444444444444", nome: "Obras Ltd." },
];

describe("NovoPeriodoPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    criarPeriodoMedicaoActionMock.mockResolvedValue({
      ok: true,
      periodoId: "periodo-novo",
    });
  });

  it("não renderiza nada quando não há empreiteira vinculada à obra", () => {
    const { container } = render(<NovoPeriodoPanel empreiteiras={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("começa colapsado, só com o botão 'Novo período'", () => {
    render(<NovoPeriodoPanel empreiteiras={EMPREITEIRAS} />);
    expect(
      screen.getByRole("button", { name: "+ Novo período" })
    ).toBeInTheDocument();
    expect(screen.queryByTestId("novo-periodo-mes")).not.toBeInTheDocument();
  });

  it("abre o formulário com a primeira empreiteira pré-selecionada", () => {
    render(<NovoPeriodoPanel empreiteiras={EMPREITEIRAS} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo período" }));
    expect(screen.getByTestId("novo-periodo-mes")).toBeInTheDocument();
    expect(screen.getByTestId("novo-periodo-empreiteira")).toHaveValue(
      EMPREITEIRAS[0].id
    );
  });

  it("em submit válido chama a action convertendo mês para o 1º dia", async () => {
    render(<NovoPeriodoPanel empreiteiras={EMPREITEIRAS} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo período" }));

    fireEvent.change(screen.getByTestId("novo-periodo-mes"), {
      target: { value: "2026-07" },
    });
    fireEvent.change(screen.getByTestId("novo-periodo-empreiteira"), {
      target: { value: EMPREITEIRAS[1].id },
    });
    fireEvent.click(screen.getByTestId("novo-periodo-submit"));

    await waitFor(() => {
      expect(criarPeriodoMedicaoActionMock).toHaveBeenCalledWith({
        mes_referencia: "2026-07-01",
        empreiteira_id: EMPREITEIRAS[1].id,
      });
    });
  });

  it("em sucesso navega para o detalhe do novo período", async () => {
    render(<NovoPeriodoPanel empreiteiras={EMPREITEIRAS} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo período" }));
    fireEvent.change(screen.getByTestId("novo-periodo-mes"), {
      target: { value: "2026-07" },
    });
    fireEvent.click(screen.getByTestId("novo-periodo-submit"));

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith("/producao/periodo-novo");
    });
  });

  it("em erro do server mantém painel aberto e mostra mensagem", async () => {
    criarPeriodoMedicaoActionMock.mockResolvedValue({
      ok: false,
      error: "Já existe um período aberto para esta empreiteira neste mês.",
    });
    render(<NovoPeriodoPanel empreiteiras={EMPREITEIRAS} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Novo período" }));
    fireEvent.change(screen.getByTestId("novo-periodo-mes"), {
      target: { value: "2026-07" },
    });
    fireEvent.click(screen.getByTestId("novo-periodo-submit"));

    await waitFor(() => {
      expect(screen.getByTestId("novo-periodo-erro")).toHaveTextContent(
        /já existe um período/i
      );
    });
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.getByTestId("novo-periodo-mes")).toBeInTheDocument();
  });
});
