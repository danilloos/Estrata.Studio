import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NovaObraPanel } from "../NovaObraPanel";

const criarObraActionMock = vi.fn();
vi.mock("@/lib/admin/obra/actions", () => ({
  criarObraAction: (input: unknown) => criarObraActionMock(input),
}));

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

const PROJETOS = [
  { id: "p1", nome: "Rodovia X" },
  { id: "p2", nome: "Rodovia Y" },
];

describe("NovaObraPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    criarObraActionMock.mockResolvedValue({ ok: true });
  });

  // T-165 f3: antes o botão ficava desabilitado; a pílula do FormPanel não
  // desabilita, então o painel abre e ORIENTA em vez de mostrar um form vazio.
  it("sem concessões, o painel orienta a cadastrar uma em vez de mostrar o formulário", () => {
    render(<NovaObraPanel projetos={[]} lotes={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova obra" }));
    expect(screen.getByText(/Cadastre uma concessão em Projetos/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Criar obra" })).not.toBeInTheDocument();
  });

  it("começa colapsado, só com o botão 'Nova obra'", () => {
    render(<NovaObraPanel projetos={PROJETOS} lotes={[]} />);
    expect(screen.getByRole("button", { name: "+ Nova obra" })).toBeInTheDocument();
    expect(screen.queryByText("Nome")).not.toBeInTheDocument();
  });

  it("abre o formulário com a primeira concessão pré-selecionada", () => {
    render(<NovaObraPanel projetos={PROJETOS} lotes={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova obra" }));
    expect(screen.getByText("Nome")).toBeInTheDocument();
    const select = screen.getByText("Concessão").parentElement!.querySelector("select")!;
    expect(select.value).toBe("p1");
  });

  it("em submit válido chama a action com os campos preenchidos", async () => {
    render(<NovaObraPanel projetos={PROJETOS} lotes={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova obra" }));

    const nomeInput = screen.getByText("Nome").parentElement!.querySelector("input")!;
    fireEvent.change(nomeInput, { target: { value: "Obra X" } });
    const select = screen.getByText("Concessão").parentElement!.querySelector("select")!;
    fireEvent.change(select, { target: { value: "p2" } });

    fireEvent.click(screen.getByRole("button", { name: "Criar obra" }));

    await waitFor(() => {
      expect(criarObraActionMock).toHaveBeenCalledWith({
        nome: "Obra X",
        codigo: "",
        projeto_id: "p2",
        status: "ativo",
        // T-166: sem lote escolhido, envia "" — o schema converte em null.
        lote_concessao_id: "",
      });
    });
  });

  it("em sucesso fecha o painel e chama router.refresh", async () => {
    render(<NovaObraPanel projetos={PROJETOS} lotes={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova obra" }));
    const nomeInput = screen.getByText("Nome").parentElement!.querySelector("input")!;
    fireEvent.change(nomeInput, { target: { value: "Obra X" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar obra" }));

    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Nome")).not.toBeInTheDocument();
  });

  it("em erro do server mantém o painel aberto e mostra a mensagem", async () => {
    criarObraActionMock.mockResolvedValueOnce({
      ok: false,
      error: "Já existe uma obra com este código nesta concessão.",
      fieldErrors: { codigo: "Código já em uso." },
    });
    render(<NovaObraPanel projetos={PROJETOS} lotes={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova obra" }));
    const nomeInput = screen.getByText("Nome").parentElement!.querySelector("input")!;
    fireEvent.change(nomeInput, { target: { value: "Obra X" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar obra" }));

    await waitFor(() => {
      expect(screen.getByText("Já existe uma obra com este código nesta concessão.")).toBeInTheDocument();
    });
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

describe("T-166 NovaObraPanel — seletor de Lote", () => {
  const LOTES = [
    { id: "l1", projeto_id: "p1", codigo: "L001", descricao: "Lote norte" },
    { id: "l2", projeto_id: "p1", codigo: "L002", descricao: "Lote sul" },
    { id: "l9", projeto_id: "p2", codigo: "L009", descricao: "Lote da outra concessão" },
  ];

  function abrir() {
    render(<NovaObraPanel projetos={PROJETOS} lotes={LOTES} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova obra" }));
  }
  const loteSelect = () => screen.getByTestId("obra-lote-select") as HTMLSelectElement;
  const concessaoSelect = () =>
    screen.getByText("Concessão").parentElement!.querySelector("select")!;

  beforeEach(() => {
    vi.clearAllMocks();
    criarObraActionMock.mockResolvedValue({ ok: true });
  });

  it("oferece só os lotes da concessão selecionada, mais 'Sem lote'", () => {
    abrir();
    const opcoes = Array.from(loteSelect().options).map((o) => o.textContent);
    expect(opcoes).toEqual(["Sem lote", "L001 — Lote norte", "L002 — Lote sul"]);
  });

  it("trocar a concessão zera o lote escolhido", () => {
    // Sem este reset o form enviaria um lote da concessão antiga — a action
    // recusaria, mas o usuário veria um erro que ele não entende de onde veio.
    abrir();
    fireEvent.change(loteSelect(), { target: { value: "l1" } });
    expect(loteSelect().value).toBe("l1");

    fireEvent.change(concessaoSelect(), { target: { value: "p2" } });
    expect(loteSelect().value).toBe("");
    expect(Array.from(loteSelect().options).map((o) => o.value)).toEqual(["", "l9"]);
  });

  it("envia o lote escolhido na criação", async () => {
    abrir();
    fireEvent.change(screen.getByText("Nome").parentElement!.querySelector("input")!, {
      target: { value: "Duplicação km 100" },
    });
    fireEvent.change(loteSelect(), { target: { value: "l2" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar obra" }));

    await waitFor(() =>
      expect(criarObraActionMock).toHaveBeenCalledWith(
        expect.objectContaining({ projeto_id: "p1", lote_concessao_id: "l2" })
      )
    );
  });
});
