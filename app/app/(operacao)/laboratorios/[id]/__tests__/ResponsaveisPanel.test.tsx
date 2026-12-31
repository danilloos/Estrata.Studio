import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { marcar, desmarcar, refresh } = vi.hoisted(() => ({ marcar: vi.fn(), desmarcar: vi.fn(), refresh: vi.fn() }));
vi.mock("../../actions", () => ({ marcarResponsavelAction: marcar, desmarcarResponsavelAction: desmarcar }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { ResponsaveisPanel } from "../ResponsaveisPanel";

const ANA = { user_id: "u1", nome: "Ana Exemplo", marcado: true, funcao: "Laboratorista responsável", vale: true };
const BIA = { user_id: "u2", nome: "Bia Exemplo", marcado: false, funcao: null, vale: true };

beforeEach(() => {
  marcar.mockReset().mockResolvedValue({ ok: true });
  desmarcar.mockReset().mockResolvedValue({ ok: true });
  refresh.mockReset();
});

describe("ResponsaveisPanel", () => {
  it("administrador marca com a função e desmarca", async () => {
    render(<ResponsaveisPanel laboratorioId="l1" podeMarcar pessoas={[ANA, BIA]} />);
    expect(screen.queryByTestId("responsavel-falta")).toBeNull();
    fireEvent.change(screen.getByLabelText("Pessoa"), { target: { value: "u2" } });
    fireEvent.change(screen.getByLabelText("Função no laudo"), { target: { value: "Técnica de laboratório" } });
    fireEvent.submit(screen.getByTestId("responsavel-form"));
    await waitFor(() => expect(marcar).toHaveBeenCalledWith("l1", "u2", "Técnica de laboratório"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Desmarcar Ana Exemplo" }));
    await waitFor(() => expect(desmarcar).toHaveBeenCalledWith("l1", "u1"));
  });

  it("ninguém marcado, ou marcado que não vale mais: avisa", () => {
    const { rerender } = render(<ResponsaveisPanel laboratorioId="l1" podeMarcar pessoas={[]} />);
    expect(screen.getByTestId("responsavel-falta")).toBeInTheDocument();
    expect(screen.getByTestId("responsavel-sem-candidato")).toBeInTheDocument();
    rerender(<ResponsaveisPanel laboratorioId="l1" podeMarcar pessoas={[{ ...ANA, vale: false }]} />);
    expect(screen.getByTestId("responsavel-falta")).toBeInTheDocument();
    expect(screen.getByText(/Não pode assinar/)).toBeInTheDocument();
  });

  it("quem não é administrador vê quem está marcado e a quem pedir, sem botão", () => {
    const { rerender } = render(<ResponsaveisPanel laboratorioId="l1" podeMarcar={false} pessoas={[ANA]} />);
    expect(screen.getByText("Ana Exemplo, Laboratorista responsável")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<ResponsaveisPanel laboratorioId="l1" podeMarcar={false} pessoas={[]} />);
    expect(screen.getByTestId("responsavel-falta")).toHaveTextContent("administrador");
  });

  it("recusa e leitura que falhou aparecem na tela", async () => {
    desmarcar.mockResolvedValue({ ok: false, error: "Recusado." });
    const { rerender } = render(<ResponsaveisPanel laboratorioId="l1" podeMarcar pessoas={[ANA]} />);
    fireEvent.click(screen.getByTestId("responsavel-desmarcar-u1"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Recusado.");
    rerender(<ResponsaveisPanel laboratorioId="l1" podeMarcar pessoas={null} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler");
  });
});
