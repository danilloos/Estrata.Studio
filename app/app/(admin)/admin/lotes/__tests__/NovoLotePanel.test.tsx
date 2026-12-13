import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NovoLotePanel } from "../NovoLotePanel";

const criarLoteActionMock = vi.fn();
vi.mock("@/lib/admin/lote/actions", () => ({
  criarLoteConcessaoAction: (input: unknown) => criarLoteActionMock(input),
}));

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

const PROJETOS = [
  { id: "33333333-3333-3333-3333-333333333333", nome: "Concessão Exemplo" },
  { id: "44444444-4444-4444-4444-444444444444", nome: "Outra concessão" },
];

function abrir() {
  fireEvent.click(screen.getByRole("button", { name: "+ Novo lote" }));
}

describe("T-166 NovoLotePanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    criarLoteActionMock.mockResolvedValue({ ok: true });
  });

  it("começa fechado, só com a pílula '+ Novo lote'", () => {
    render(<NovoLotePanel projetos={PROJETOS} />);
    expect(screen.getByRole("button", { name: "+ Novo lote" })).toBeInTheDocument();
    expect(screen.queryByTestId("novo-lote-codigo")).not.toBeInTheDocument();
  });

  it("abre o cadastro flutuante com a primeira concessão pré-selecionada", () => {
    render(<NovoLotePanel projetos={PROJETOS} />);
    abrir();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByTestId("novo-lote-projeto")).toHaveValue(PROJETOS[0].id);
  });

  it("em submit chama a action com concessão, código e descrição", async () => {
    render(<NovoLotePanel projetos={PROJETOS} />);
    abrir();
    fireEvent.change(screen.getByTestId("novo-lote-projeto"), { target: { value: PROJETOS[1].id } });
    fireEvent.change(screen.getByTestId("novo-lote-codigo"), { target: { value: "L001" } });
    fireEvent.change(screen.getByTestId("novo-lote-descricao"), { target: { value: "Lote 1 norte" } });
    fireEvent.click(screen.getByTestId("novo-lote-salvar"));

    await waitFor(() =>
      expect(criarLoteActionMock).toHaveBeenCalledWith({
        projeto_id: PROJETOS[1].id,
        codigo: "L001",
        descricao: "Lote 1 norte",
      })
    );
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("mostra o erro de campo devolvido pela action e mantém o painel aberto", async () => {
    criarLoteActionMock.mockResolvedValue({
      ok: false,
      error: "Já existe um lote com este código nesta concessão.",
      fieldErrors: { codigo: "Código já em uso nesta concessão." },
    });
    render(<NovoLotePanel projetos={PROJETOS} />);
    abrir();
    fireEvent.change(screen.getByTestId("novo-lote-codigo"), { target: { value: "L001" } });
    fireEvent.change(screen.getByTestId("novo-lote-descricao"), { target: { value: "x" } });
    fireEvent.click(screen.getByTestId("novo-lote-salvar"));

    expect(await screen.findByText("Código já em uso nesta concessão.")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("sem concessão cadastrada, orienta em vez de mostrar formulário vazio", () => {
    render(<NovoLotePanel projetos={[]} />);
    abrir();
    expect(screen.getByText(/Cadastre uma concessão em Projetos/)).toBeInTheDocument();
    expect(screen.queryByTestId("novo-lote-salvar")).not.toBeInTheDocument();
  });
});
