import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({
  ctx: { isPlatformAdmin: false, isTenantAdmin: true, tenantId: "A" } as { isPlatformAdmin: boolean; isTenantAdmin: boolean; tenantId: string | null },
  painel: vi.fn(),
  lista: vi.fn(),
  incluir: vi.fn(),
  remover: vi.fn(),
  refresh: vi.fn(),
  push: vi.fn(),
  auth: null as { isTenantAdmin: boolean } | null,
}));
vi.mock("@/lib/auth", () => ({
  autorizar: async () => h.auth ?? h.ctx,
  podeAdministrarCliente: (c: { isTenantAdmin?: boolean } | null) => Boolean(c?.isTenantAdmin),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
  useRouter: () => ({ refresh: h.refresh, push: h.push }),
}));
vi.mock("@/components/ui/CadastroFlutuante", () => ({
  CadastroFlutuante: (p: { ctaLabel: string; children: React.ReactNode }) => (
    <div>
      <button type="button">{p.ctaLabel}</button>
      {p.children}
    </div>
  ),
}));
vi.mock("@/lib/admin/queries", () => ({
  requireAdmin: async () => h.ctx,
  getTenantById: async (id: string) => ({ id, nome: `Cliente ${id}` }),
  getPrazoNcAutomatica: async () => 7,
  getPrazoContestacao: async () => 7,
}));
vi.mock("@/lib/cnpj_aceito/queries", () => ({ listarCnpjAceitos: h.lista }));
vi.mock("../actions", () => ({ incluirCnpjAceitoAction: h.incluir, removerCnpjAceitoAction: h.remover }));
vi.mock("../../clientes/[id]/TenantFormPanel", () => ({
  TenantFormPanel: (p: unknown) => {
    h.painel(p);
    return null;
  },
}));

import Page from "../page";

const LINHAS = [
  { id: "l1", cnpj: "11222333000181", razao_social: "Empresa Exemplo Ltda", criado_em: "2027-01-01T00:00:00Z" },
  { id: "l2", cnpj: "11444777000161", razao_social: "Empresa Exemplo Filial Ltda", criado_em: "2027-01-01T00:00:00Z" },
];

describe("/admin/minha-empresa", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.ctx = { isPlatformAdmin: false, isTenantAdmin: true, tenantId: "A" };
    h.auth = null;
    h.lista.mockResolvedValue(LINHAS);
    h.incluir.mockResolvedValue({ ok: true });
    h.remover.mockResolvedValue({ ok: true });
  });

  it("administrador do cliente abre o cadastro da própria empresa, com o prazo editável", async () => {
    render(await Page());
    expect(screen.getByRole("heading", { level: 1, name: "Minha empresa" })).toBeInTheDocument();
    expect(h.painel.mock.calls[0][0]).toMatchObject({ tenant: { id: "A" }, isOwnTenant: true, soEmpresa: true, prazoNcAutomaticaDias: 7, podeEditarPrazoNc: true });
  });

  it("Master sem ser administrador do cliente vê o prazo sem poder mudar", async () => {
    h.ctx = { isPlatformAdmin: true, isTenantAdmin: false, tenantId: "A" };
    render(await Page());
    expect(h.painel.mock.calls[0][0]).toMatchObject({ podeEditarPrazoNc: false });
  });

  it("sem cliente ativo não há o que mostrar", async () => {
    h.ctx = { isPlatformAdmin: true, isTenantAdmin: false, tenantId: null };
    await expect(Page()).rejects.toThrow("notFound");
  });

  it("administrador do cliente vê a seção com inclusão e remoção", async () => {
    render(await Page());
    expect(screen.getByRole("heading", { name: "CNPJ aceitos como destinatário da nota fiscal" })).toBeInTheDocument();
    expect(screen.getByText("Matriz e filiais da empresa. Nota de ligante por arquivo com destinatário fora desta lista é recusada.")).toBeInTheDocument();
    expect(screen.getAllByTestId("cnpj-aceito-linha")).toHaveLength(2);
    expect(screen.getByText("11.222.333/0001-81")).toBeInTheDocument();
    expect(screen.getByTestId("cnpj-aceito-form")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^Remover/ })).toHaveLength(2);
  });

  it("administrador da plataforma vê a lista sem inclusão", async () => {
    h.ctx = { isPlatformAdmin: true, isTenantAdmin: false, tenantId: "A" };
    render(await Page());
    expect(screen.getAllByTestId("cnpj-aceito-linha")).toHaveLength(2);
    expect(screen.queryByTestId("cnpj-aceito-form")).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^Remover/ })).toHaveLength(0);
  });

  it("botão de inclusão segue a mesma função da action: podeAdministrarCliente(autorizar())", async () => {
    h.auth = { isTenantAdmin: false };
    render(await Page());
    expect(screen.queryByTestId("cnpj-aceito-form")).toBeNull();
    expect(screen.queryAllByRole("button", { name: /^Remover/ })).toHaveLength(0);
  });

  it("falha de leitura da lista não vira lista vazia", async () => {
    h.lista.mockResolvedValue(null);
    render(await Page());
    expect(screen.getByText("Não foi possível ler a lista agora. Atualize a página.")).toBeInTheDocument();
    expect(screen.queryByTestId("cnpj-aceito-linha")).toBeNull();
  });

  it("lista vazia avisa que a nota por arquivo fica recusada", async () => {
    h.lista.mockResolvedValue([]);
    render(await Page());
    expect(screen.getByText(/Nenhum CNPJ aceito/)).toBeInTheDocument();
  });

  it("incluir manda os dois campos para a action", async () => {
    render(await Page());
    const form = screen.getByTestId("cnpj-aceito-form");
    fireEvent.change(within(form).getByLabelText("CNPJ"), { target: { value: "11.444.777/0001-61" } });
    fireEvent.change(within(form).getByLabelText("Razão social"), { target: { value: "Empresa Exemplo Ltda" } });
    fireEvent.submit(form);
    await waitFor(() => expect(h.incluir).toHaveBeenCalledTimes(1));
    const fd = h.incluir.mock.calls[0][1] as FormData;
    expect(fd.get("cnpj")).toBe("11.444.777/0001-61");
    expect(fd.get("razao_social")).toBe("Empresa Exemplo Ltda");
  });

  it("a frase de recusa da action aparece junto do formulário", async () => {
    h.incluir.mockResolvedValue({ ok: false, error: "Este CNPJ já está na lista." });
    render(await Page());
    fireEvent.submit(screen.getByTestId("cnpj-aceito-form"));
    expect(await screen.findByText("Este CNPJ já está na lista.")).toBeInTheDocument();
  });

  it("o formulário de inclusão vem no painel flutuante aberto pelo botão Incluir CNPJ", async () => {
    render(await Page());
    expect(screen.getByRole("button", { name: "Incluir CNPJ" })).toBeInTheDocument();
  });

  it("incluir com sucesso fecha o painel (tira o ?novo da URL)", async () => {
    render(await Page());
    fireEvent.submit(screen.getByTestId("cnpj-aceito-form"));
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/admin/minha-empresa"));
  });

  it("remover pede confirmação e só chama a action depois dela", async () => {
    render(await Page());
    fireEvent.click(screen.getAllByRole("button", { name: /^Remover/ })[0]);
    expect(h.remover).not.toHaveBeenCalled();
    expect(await screen.findByText("Sem este CNPJ na lista, nota de ligante por arquivo com este destinatário é recusada.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar remoção" }));
    await waitFor(() => expect(h.remover).toHaveBeenCalledWith("l1"));
  });
});
