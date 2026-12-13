import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { NovoTenantPanel } from "../NovoTenantPanel";

const criarTenantActionMock = vi.fn();
vi.mock("@/lib/admin/tenant/actions", () => ({
  criarTenantAction: (input: unknown) => criarTenantActionMock(input),
}));

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

describe("NovoTenantPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    criarTenantActionMock.mockResolvedValue({ ok: true });
  });

  it("começa colapsado, só com o botão 'Nova concessão'", () => {
    render(<NovoTenantPanel />);
    expect(screen.getByRole("button", { name: "+ Nova concessão" })).toBeInTheDocument();
    expect(screen.queryByText("Slug")).not.toBeInTheDocument();
  });

  it("Cancelar fecha o formulário sem submeter", () => {
    render(<NovoTenantPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova concessão" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText("Slug")).not.toBeInTheDocument();
    expect(criarTenantActionMock).not.toHaveBeenCalled();
  });

  it("em submit válido chama a action com os campos preenchidos", async () => {
    render(<NovoTenantPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova concessão" }));

    fireEvent.change(screen.getByText("Nome").parentElement!.querySelector("input")!, { target: { value: "Nova Concessão" } });
    fireEvent.change(screen.getByText("Slug").parentElement!.querySelector("input")!, { target: { value: "nova-concessao" } });
    fireEvent.change(screen.getByText("CNPJ").parentElement!.querySelector("input")!, { target: { value: "12345678000190" } });

    fireEvent.click(screen.getByRole("button", { name: "Criar concessão" }));

    await waitFor(() => {
      expect(criarTenantActionMock).toHaveBeenCalledWith({
        nome: "Nova Concessão",
        slug: "nova-concessao",
        cnpj: "12345678000190",
        politica_qualidade_nome: "",
        politica_qualidade_codigo: "",
      });
    });
  });

  it("T-227 S2.1: mostra os campos opcionais de política de qualidade e os envia", async () => {
    render(<NovoTenantPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova concessão" }));
    expect(screen.getByText("Política de qualidade")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nome do documento"), { target: { value: "Política X" } });
    fireEvent.change(screen.getByLabelText("Código do documento"), { target: { value: "IN-ENG-01-R07" } });
    fireEvent.change(screen.getByText("Nome").parentElement!.querySelector("input")!, { target: { value: "N" + "ova" } });
    fireEvent.change(screen.getByText("Slug").parentElement!.querySelector("input")!, { target: { value: "nova" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar concessão" }));
    await waitFor(() => expect(criarTenantActionMock).toHaveBeenCalled());
    expect(criarTenantActionMock.mock.calls[0][0]).toMatchObject({
      politica_qualidade_nome: "Política X",
      politica_qualidade_codigo: "IN-ENG-01-R07",
    });
  });

  it("em erro do server mantém o painel aberto e mostra a mensagem", async () => {
    criarTenantActionMock.mockResolvedValueOnce({
      ok: false,
      error: "Já existe uma concessão com este slug.",
      fieldErrors: { slug: "Slug já em uso." },
    });
    render(<NovoTenantPanel />);
    fireEvent.click(screen.getByRole("button", { name: "+ Nova concessão" }));
    fireEvent.change(screen.getByText("Nome").parentElement!.querySelector("input")!, { target: { value: "Nova Concessão" } });
    fireEvent.change(screen.getByText("Slug").parentElement!.querySelector("input")!, { target: { value: "nova-concessao" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar concessão" }));

    await waitFor(() => {
      expect(screen.getByText("Já existe uma concessão com este slug.")).toBeInTheDocument();
    });
    expect(screen.getByText("Slug já em uso.")).toBeInTheDocument();
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
