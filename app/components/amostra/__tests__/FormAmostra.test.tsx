import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FormAmostra } from "../FormAmostra";

const LABS = [{ id: "l1", nome: "Laboratório A" }, { id: "l2", nome: "Laboratório B" }];
const montar = (extra: object = {}) => {
  const salvar = vi.fn(async () => ({ ok: true as const }));
  render(<FormAmostra inicial={{ colhidaEm: "2026-12-20T08:30" }} laboratorios={LABS} rotuloSalvar="Salvar" salvar={salvar} {...extra} />);
  return salvar;
};

describe("FormAmostra", () => {
  it("trocar o material troca origens e ensaios e limpa os marcados", () => {
    montar();
    fireEvent.click(screen.getByLabelText("Mistura asfáltica"));
    fireEvent.click(screen.getByLabelText("Densidade máxima (Rice)"));
    expect(screen.getByLabelText("Densidade máxima (Rice)")).toBeChecked();
    fireEvent.click(screen.getByLabelText("Ligante"));
    expect(screen.queryByLabelText("Densidade máxima (Rice)")).toBeNull();
    fireEvent.click(screen.getByLabelText("Mistura asfáltica"));
    expect(screen.getByLabelText("Densidade máxima (Rice)")).not.toBeChecked();
  });
  it("sem laboratório não salva; com ele manda os dados", async () => {
    const salvar = montar();
    fireEvent.click(screen.getByLabelText("Mistura asfáltica"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByText("Escolha o laboratório de destino.")).toBeInTheDocument();
    expect(salvar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Laboratório de destino"), { target: { value: "l2" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(salvar).toHaveBeenCalledWith(expect.objectContaining({ material: "mistura", laboratorioId: "l2" }), ""));
  });
  it("laboratório: não escolhe destino e precisa escolher a obra", () => {
    const salvar = montar({ laboratorios: null, obras: [{ id: "o1", nome: "Obra 1" }, { id: "o2", nome: "Obra 2" }] });
    expect(screen.queryByLabelText("Laboratório de destino")).toBeNull();
    fireEvent.click(screen.getByLabelText("Ligante"));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByText("Escolha a obra.")).toBeInTheDocument();
    expect(salvar).not.toHaveBeenCalled();
  });
  it("erro do servidor por campo aparece no campo e o botão volta", async () => {
    montar({ salvar: async () => ({ ok: false, error: "x", fieldErrors: { local: "Informe o caminhão, o km ou a pilha." } }) });
    fireEvent.click(screen.getByLabelText("Ligante"));
    fireEvent.change(screen.getByLabelText("Laboratório de destino"), { target: { value: "l1" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("Informe o caminhão, o km ou a pilha.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });
});
