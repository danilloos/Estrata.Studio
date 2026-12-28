import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TenantFormPanel } from "../[id]/TenantFormPanel";
import type { TenantRow } from "@/lib/admin/schema";

const salvarMock = vi.fn();
vi.mock("@/lib/admin/tenant/actions", () => ({
  salvarTenantAction: (id: string, input: unknown) => salvarMock(id, input),
  uploadLogoAction: vi.fn(),
}));
vi.mock("@/lib/platform/actions", () => ({ trocarClienteAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

const tenant: TenantRow = {
  id: "t1",
  nome: "Cliente",
  slug: "cliente",
  cnpj: null,
  status: "ativo",
  max_versoes_restauraveis: 2,
  logo_url: null,
  logo_branca_url: null,
  cor_acento: "#0B4F86",
  endereco: null,
  municipio: null,
  uf: null,
  cep: null,
  politica_qualidade_nome: "Política X",
  politica_qualidade_codigo: null,
  criado_em: "2026-01-01",
  usuarios: 1,
  projetos: 1,
};

describe("TenantFormPanel — Política de qualidade (T-227 S2.1)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    salvarMock.mockResolvedValue({ ok: true });
  });

  it("mostra o título e os dois campos opcionais com rótulo acessível", () => {
    render(<TenantFormPanel tenant={tenant} isOwnTenant />);
    expect(screen.getByText("Política de qualidade")).toBeInTheDocument();
    expect(screen.getByLabelText("Nome do documento")).toHaveValue("Política X");
    expect(screen.getByLabelText("Código do documento")).toHaveValue("");
  });

  it("envia os dois campos na action", async () => {
    render(<TenantFormPanel tenant={tenant} isOwnTenant />);
    fireEvent.change(screen.getByLabelText("Código do documento"), {
      target: { value: "IN-ENG-01-R07" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(salvarMock).toHaveBeenCalled());
    expect(salvarMock.mock.calls[0][1]).toMatchObject({
      politica_qualidade_nome: "Política X",
      politica_qualidade_codigo: "IN-ENG-01-R07",
    });
  });
});

describe("TenantFormPanel — cor do cliente (DECISÃO-390)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    salvarMock.mockResolvedValue({ ok: true });
  });

  it("envia a cor escolhida; cor que não lembra situação sai sem aviso", async () => {
    render(<TenantFormPanel tenant={tenant} isOwnTenant />);
    fireEvent.change(screen.getByLabelText("Cor do cliente"), { target: { value: "#064b63" } });
    expect(screen.queryByText(/podem ser confundidos/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(salvarMock).toHaveBeenCalled());
    expect(salvarMock.mock.calls[0][1]).toMatchObject({ cor_acento: "#064b63" });
  });

  it("vermelho avisa e não impede; o botão volta às cores do sistema", () => {
    render(<TenantFormPanel tenant={{ ...tenant, cor_acento: "#C62828" }} isOwnTenant />);
    expect(screen.getByText(/podem ser confundidos/)).toHaveTextContent("reprovado");
    fireEvent.click(screen.getByRole("button", { name: "Usar as cores do sistema" }));
    expect(screen.getByLabelText("Cor do cliente")).toHaveValue("#0b4f86");
    expect(screen.queryByText(/podem ser confundidos/)).toBeNull();
  });
});

describe("TenantFormPanel — prazo da NC automática (0230)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    salvarMock.mockResolvedValue({ ok: true });
  });

  it("administrador do cliente vê o prazo em dias corridos e envia o valor novo", async () => {
    render(<TenantFormPanel tenant={tenant} isOwnTenant prazoNcAutomaticaDias={7} podeEditarPrazoNc />);
    const campo = screen.getByLabelText("Prazo da NC automática (dias corridos)");
    expect(campo).toHaveValue(7);
    expect(campo).not.toBeDisabled();
    fireEvent.change(campo, { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(salvarMock).toHaveBeenCalled());
    expect(salvarMock.mock.calls[0][1]).toMatchObject({ prazo_nc_automatica_dias: 10 });
  });

  it("quem não é administrador do cliente vê o valor sem poder mudar, e o envio não leva o campo", async () => {
    render(<TenantFormPanel tenant={tenant} isOwnTenant={false} prazoNcAutomaticaDias={7} podeEditarPrazoNc={false} />);
    expect(screen.getByLabelText("Prazo da NC automática (dias corridos)")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(salvarMock).toHaveBeenCalled());
    expect(salvarMock.mock.calls[0][1]).not.toHaveProperty("prazo_nc_automatica_dias");
  });

  it("banco que ainda não tem a coluna: o campo não aparece e o envio não o leva", async () => {
    render(<TenantFormPanel tenant={tenant} isOwnTenant />);
    expect(screen.queryByLabelText("Prazo da NC automática (dias corridos)")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(salvarMock).toHaveBeenCalled());
    expect(salvarMock.mock.calls[0][1]).not.toHaveProperty("prazo_nc_automatica_dias");
  });
});

describe("TenantFormPanel — prazo para responder contestação (0242)", () => {
  const rotulo = "Prazo para responder contestação de NC (dias corridos)";
  beforeEach(() => {
    vi.clearAllMocks();
    salvarMock.mockResolvedValue({ ok: true });
  });

  it("administrador do cliente muda; os outros só veem; banco sem a coluna não mostra o campo", async () => {
    const { rerender } = render(<TenantFormPanel tenant={tenant} isOwnTenant prazoContestacaoDias={7} podeEditarPrazoNc />);
    fireEvent.change(screen.getByLabelText(rotulo), { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(salvarMock).toHaveBeenCalled());
    expect(salvarMock.mock.calls[0][1]).toMatchObject({ prazo_resposta_contestacao_dias: 10 });
    rerender(<TenantFormPanel tenant={tenant} isOwnTenant prazoContestacaoDias={7} />);
    expect(screen.getByLabelText(rotulo)).toBeDisabled();
    rerender(<TenantFormPanel tenant={tenant} isOwnTenant podeEditarPrazoNc />);
    expect(screen.queryByLabelText(rotulo)).toBeNull();
  });
});

describe("TenantFormPanel — tela Minha empresa (só o cadastro da empresa)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    salvarMock.mockResolvedValue({ ok: true });
  });

  it("esconde o que é da plataforma: slug, status, versões e assumir", () => {
    render(<TenantFormPanel tenant={tenant} isOwnTenant={false} soEmpresa prazoNcAutomaticaDias={7} podeEditarPrazoNc />);
    for (const rotulo of ["Slug", "Status", "Versões restauráveis por registro"]) expect(screen.queryByLabelText(rotulo)).toBeNull();
    expect(screen.queryByRole("button", { name: "Assumir este tenant" })).toBeNull();
    for (const rotulo of ["Nome", "CNPJ", "Endereço", "Município", "UF", "CEP", "Cor do cliente", "Nome do documento", "Prazo da NC automática (dias corridos)"]) {
      expect(screen.getByLabelText(rotulo), rotulo).toBeInTheDocument();
    }
    expect(screen.getByText("Logo padrão")).toBeInTheDocument();
    expect(screen.getByText("Logo branca, para fundo escuro")).toBeInTheDocument();
  });

  it("salva o cadastro inteiro da empresa", async () => {
    render(<TenantFormPanel tenant={tenant} isOwnTenant soEmpresa prazoNcAutomaticaDias={7} podeEditarPrazoNc />);
    fireEvent.change(screen.getByLabelText("Nome"), { target: { value: "Empresa Nova" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(salvarMock).toHaveBeenCalledWith("t1", expect.objectContaining({ nome: "Empresa Nova", prazo_nc_automatica_dias: 7 })));
  });

  it("CNPJ recusado mostra a frase junto do campo", async () => {
    salvarMock.mockResolvedValue({ ok: false, error: "Confira os campos.", fieldErrors: { cnpj: "CNPJ deve ter 14 dígitos" } });
    render(<TenantFormPanel tenant={tenant} isOwnTenant soEmpresa />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("CNPJ deve ter 14 dígitos")).toBeInTheDocument();
  });
});
