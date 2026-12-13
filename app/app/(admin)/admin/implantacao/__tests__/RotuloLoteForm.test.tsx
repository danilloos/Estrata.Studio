import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { RotuloLoteForm } from "../RotuloLoteForm";
import { EtapaLotes } from "../EtapaLotes";
import { verificarParticao } from "@/lib/domain/malha/particao";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: refreshMock }),
  usePathname: () => "/admin/implantacao",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("../MalhaPreviewMapa", () => ({ MalhaPreviewMapa: () => <div /> }));
vi.mock("@/lib/admin/lote/faixa_actions", () => ({ adicionarFaixaLoteAction: vi.fn(), removerFaixaLoteAction: vi.fn() }));

const salvarMock = vi.fn();
vi.mock("@/lib/admin/lote/actions", () => ({
  criarLoteConcessaoAction: vi.fn(),
  salvarRotuloLoteAction: (...a: unknown[]) => salvarMock(...a),
}));

beforeEach(() => vi.clearAllMocks());

describe("RotuloLoteForm", () => {
  it("mostra o campo com a palavra atual, o exemplo 'Zona' e a ajuda", () => {
    render(<RotuloLoteForm projetoId="c1" rotulo="Lote" />);
    const campo = screen.getByLabelText("Como o cliente chama os lotes");
    expect(campo).toHaveValue("Lote");
    expect(campo).toHaveAttribute("placeholder", "Zona");
    expect(campo).toHaveAttribute("maxlength", "30");
  });

  it("salva a palavra e confirma", async () => {
    salvarMock.mockResolvedValue({ ok: true });
    render(<RotuloLoteForm projetoId="c1" rotulo="Lote" />);
    fireEvent.change(screen.getByLabelText("Como o cliente chama os lotes"), { target: { value: "Zona" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Salvo.")).toBeInTheDocument();
    expect(salvarMock).toHaveBeenCalledWith("c1", "Zona");
    expect(refreshMock).toHaveBeenCalled();
  });

  it("erro de campo aparece junto ao campo", async () => {
    salvarMock.mockResolvedValue({ ok: false, error: "Use de 2 a 30 caracteres.", fieldErrors: { rotulo_lote: "Use de 2 a 30 caracteres." } });
    render(<RotuloLoteForm projetoId="c1" rotulo="Lote" />);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Use de 2 a 30 caracteres.")).toBeInTheDocument();
  });
});

describe("EtapaLotes", () => {
  it("traz o campo da palavra do lote, com a palavra da concessão", () => {
    const particao = verificarParticao([], []);
    render(<EtapaLotes concessao={{ id: "c1", nome: "Demo" }} lotes={[]} marcos={[]} particao={particao} rotuloLote="Zona" />);
    expect(screen.getByLabelText("Como o cliente chama os lotes")).toHaveValue("Zona");
  });
});
