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
  cor_acento: "#1F5F8B",
  max_versoes_restauraveis: 2,
  logo_url: null,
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
