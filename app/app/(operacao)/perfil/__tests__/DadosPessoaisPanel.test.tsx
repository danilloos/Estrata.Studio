import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { DadosPessoaisPanel } from "../DadosPessoaisPanel";
import type { PerfilDados } from "@/lib/perfil/schema";

const salvarPerfilActionMock = vi.fn();
vi.mock("@/lib/perfil/actions", () => ({
  salvarPerfilAction: (...args: unknown[]) => salvarPerfilActionMock(...args),
}));

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

function buildDados(overrides: Partial<PerfilDados> = {}): PerfilDados {
  return {
    nome: "Maria Silva",
    email: "maria@x.com",
    cargo: "Engenheira",
    setor: "Qualidade",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("DadosPessoaisPanel", () => {
  it("pré-preenche os campos com os dados atuais", () => {
    render(<DadosPessoaisPanel dados={buildDados()} />);
    expect(screen.getByDisplayValue("Maria Silva")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Engenheira")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Qualidade")).toBeInTheDocument();
    expect(screen.queryByText(/telefone/i)).not.toBeInTheDocument();
  });

  it("campos vazios quando dados são null", () => {
    render(<DadosPessoaisPanel dados={buildDados({ cargo: null, setor: null })} />);
    expect(screen.getByText("Cargo").closest("label")?.querySelector("input")).toHaveValue("");
    expect(screen.getByText("Setor").closest("label")?.querySelector("input")).toHaveValue("");
  });

  it("submit chama salvarPerfilAction e revalida em sucesso", async () => {
    salvarPerfilActionMock.mockResolvedValue({ ok: true });
    render(<DadosPessoaisPanel dados={buildDados()} />);
    fireEvent.click(screen.getByRole("button", { name: /salvar dados/i }));
    await waitFor(() =>
      expect(salvarPerfilActionMock).toHaveBeenCalledWith({
        nome: "Maria Silva",
        cargo: "Engenheira",
        setor: "Qualidade",
      })
    );
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("mostra erro de campo quando a action retorna fieldErrors", async () => {
    salvarPerfilActionMock.mockResolvedValue({
      ok: false,
      error: "Verifique os campos.",
      fieldErrors: { nome: "Nome deve ter ao menos 2 caracteres" },
    });
    render(<DadosPessoaisPanel dados={buildDados()} />);
    fireEvent.click(screen.getByRole("button", { name: /salvar dados/i }));
    expect(await screen.findByText(/ao menos 2 caracteres/)).toBeInTheDocument();
  });
});
