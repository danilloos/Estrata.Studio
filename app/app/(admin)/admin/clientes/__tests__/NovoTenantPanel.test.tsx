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

const BOTAO = "Criar cliente e enviar convite";

function abrir() {
  render(<NovoTenantPanel />);
  fireEvent.click(screen.getByRole("button", { name: "+ Nova concessão" }));
}
function preencherEmpresa(nome = "Nova Concessão", slug = "nova-concessao") {
  fireEvent.change(screen.getByText("Nome").parentElement!.querySelector("input")!, { target: { value: nome } });
  fireEvent.change(screen.getByText("Slug").parentElement!.querySelector("input")!, { target: { value: slug } });
}
function preencherAdmin(nome = "Ana Exemplo", email = "ana@exemplo.com.br") {
  fireEvent.change(screen.getByLabelText("Nome do administrador da empresa"), { target: { value: nome } });
  fireEvent.change(screen.getByLabelText("E-mail do administrador da empresa"), { target: { value: email } });
}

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
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByText("Slug")).not.toBeInTheDocument();
    expect(criarTenantActionMock).not.toHaveBeenCalled();
  });

  it("pede nome e e-mail do administrador, com a ajuda de uma linha e o botão novo", () => {
    abrir();
    expect(screen.getByLabelText("Nome do administrador da empresa")).toBeRequired();
    expect(screen.getByLabelText("E-mail do administrador da empresa")).toBeRequired();
    expect(screen.getByLabelText("E-mail do administrador da empresa")).toHaveAttribute("type", "email");
    expect(
      screen.getByText("Esta pessoa recebe um convite por e-mail e administra só esta empresa."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: BOTAO })).toBeInTheDocument();
  });

  it("em submit válido chama a action com a empresa e o administrador", async () => {
    abrir();
    preencherEmpresa();
    fireEvent.change(screen.getByText("CNPJ").parentElement!.querySelector("input")!, { target: { value: "12345678000190" } });
    preencherAdmin();
    fireEvent.click(screen.getByRole("button", { name: BOTAO }));

    await waitFor(() => {
      expect(criarTenantActionMock).toHaveBeenCalledWith({
        nome: "Nova Concessão",
        slug: "nova-concessao",
        cnpj: "12345678000190",
        politica_qualidade_nome: "",
        politica_qualidade_codigo: "",
        admin_nome: "Ana Exemplo",
        admin_email: "ana@exemplo.com.br",
      });
    });
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("T-227 S2.1: mostra os campos opcionais de política de qualidade e os envia", async () => {
    abrir();
    expect(screen.getByText("Política de qualidade")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Nome do documento"), { target: { value: "Política X" } });
    fireEvent.change(screen.getByLabelText("Código do documento"), { target: { value: "IN-ENG-01-R07" } });
    preencherEmpresa("Nova", "nova");
    preencherAdmin();
    fireEvent.click(screen.getByRole("button", { name: BOTAO }));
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
    abrir();
    preencherEmpresa();
    preencherAdmin();
    fireEvent.click(screen.getByRole("button", { name: BOTAO }));

    await waitFor(() => {
      expect(screen.getByText("Já existe uma concessão com este slug.")).toBeInTheDocument();
    });
    expect(screen.getByText("Slug já em uso.")).toBeInTheDocument();
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("e-mail que já tem conta: erro junto do campo do e-mail, painel aberto, o que foi digitado fica", async () => {
    criarTenantActionMock.mockResolvedValueOnce({
      ok: false,
      error: "Já existe uma conta com este e-mail.",
      fieldErrors: { admin_email: "Já existe uma conta com este e-mail." },
    });
    abrir();
    preencherEmpresa();
    preencherAdmin();
    fireEvent.click(screen.getByRole("button", { name: BOTAO }));

    await waitFor(() => expect(screen.getAllByText("Já existe uma conta com este e-mail.").length).toBeGreaterThan(0));
    expect(screen.getByLabelText(/^E-mail do administrador da empresa/)).toHaveValue("ana@exemplo.com.br");
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("sem motor de e-mail: cliente criado, painel fica aberto com o link para copiar", async () => {
    criarTenantActionMock.mockResolvedValueOnce({
      ok: true,
      emailEnviado: false,
      conviteLink: "https://app.exemplo.com.br/convite?token=TOKEN-DE-TESTE",
    });
    abrir();
    preencherEmpresa();
    preencherAdmin();
    fireEvent.click(screen.getByRole("button", { name: BOTAO }));

    await waitFor(() => expect(screen.getByRole("button", { name: "Copiar link" })).toBeInTheDocument());
    expect(screen.getByRole("alert")).toHaveTextContent(/e-mail não foi enviado/);
    expect(screen.getAllByRole("button", { name: "Fechar" }).length).toBeGreaterThan(0);
    // O cliente já existe: a lista atualiza e o formulário não pode ser reenviado (criaria outro).
    expect(refreshMock).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: BOTAO })).not.toBeInTheDocument();
  });
});
