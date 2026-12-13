import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CaminhaoListagem } from "../CaminhaoListagem";
import type { CaminhaoListRow } from "@/lib/caminhao/schema";

vi.mock("@/components/caminhao/CaminhaoFormPanel", () => ({
  CaminhaoFormPanel: (p: { caminhao?: { id: string; angulosFaltando: string[] } }) => (
    <div data-testid="painel-fotos">{p.caminhao?.id}:{p.caminhao?.angulosFaltando.join(",")}</div>
  ),
}));

const base: CaminhaoListRow = {
  id: "c-1", placa: "ABC1234", capacidade_t: 30, capacidade_m3: 18, ativo: true,
  empreiteira_id: "e-1", empreiteira_nome: "Alfa",
  angulos: ["frontal", "traseira", "lateral"],
  motorista: { nome: "Zé", whatsapp: "5571999998888" },
};

vi.mock("@/lib/caminhao/actions", () => ({ trocarMotoristaAction: vi.fn() }));

describe("CaminhaoListagem", () => {
  it("motorista só aparece para quem pode ver (DECISÃO-79)", () => {
    const { rerender } = render(<CaminhaoListagem rows={[base]} empreiteiras={[]} podeCadastrar />);
    expect(screen.queryByText(/Motorista:/)).toBeNull();
    rerender(<CaminhaoListagem rows={[base]} empreiteiras={[]} podeCadastrar verMotorista />);
    expect(screen.getByText("Motorista: Zé ((71) 99999-8888)")).toBeInTheDocument();
  });

  it("mostra placa formatada, empreiteira, capacidade em t e m³ e o selo completo", () => {
    render(<CaminhaoListagem rows={[base]} empreiteiras={[]} podeCadastrar />);
    expect(screen.getByText("ABC-1234")).toBeInTheDocument();
    expect(screen.getByText("Alfa")).toBeInTheDocument();
    expect(screen.getByText(/30 t/)).toBeInTheDocument();
    expect(screen.getByText(/18 m³/)).toBeInTheDocument();
    expect(screen.getByText("completo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /completar fotos/i })).not.toBeInTheDocument();
  });

  it("Mercosul sem hífen; selo 'faltam N fotos' e botão para completar só com permissão", () => {
    const row = { ...base, id: "c-2", placa: "ABC1D23", angulos: ["frontal"] };
    const { rerender } = render(<CaminhaoListagem rows={[row]} empreiteiras={[]} podeCadastrar={false} />);
    expect(screen.getByText("ABC1D23")).toBeInTheDocument();
    expect(screen.getByText("faltam 2 fotos")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /completar fotos/i })).not.toBeInTheDocument();

    rerender(<CaminhaoListagem rows={[row]} empreiteiras={[]} podeCadastrar />);
    fireEvent.click(screen.getByRole("button", { name: /completar fotos/i }));
    expect(screen.getByTestId("painel-fotos")).toHaveTextContent("c-2:traseira,lateral");
  });

  it("marca caminhão inativo", () => {
    render(<CaminhaoListagem rows={[{ ...base, ativo: false }]} empreiteiras={[]} podeCadastrar />);
    expect(screen.getByText(/inativo/i)).toBeInTheDocument();
    expect(screen.queryByText(/criada na usina/i)).not.toBeInTheDocument();
  });

  it("lista vazia mostra aviso", () => {
    render(<CaminhaoListagem rows={[]} empreiteiras={[]} podeCadastrar />);
    expect(screen.getByText(/nenhum caminhão/i)).toBeInTheDocument();
  });
});
