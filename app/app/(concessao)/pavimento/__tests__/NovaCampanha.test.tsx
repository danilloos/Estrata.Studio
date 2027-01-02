import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ criar: vi.fn(), refresh: vi.fn() }));

vi.mock("@/lib/pavimento/monitoracao/actions", () => ({ criarCampanhaAction: (fd: FormData) => h.criar(fd) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh, push: vi.fn() }) }));

import { NovaCampanha } from "../NovaCampanha";

beforeEach(() => {
  h.criar.mockReset();
  h.refresh.mockReset();
});

async function abrirPainel() {
  render(<NovaCampanha />);
  fireEvent.click(screen.getByRole("button", { name: /nova campanha/i }));
  return screen.findByLabelText(/^Nome da campanha/);
}

describe("NovaCampanha", () => {
  it("abre flutuante sobre a lista, manda os campos para a action e atualiza a lista", async () => {
    h.criar.mockResolvedValue({ ok: true, id: "c1" });
    fireEvent.change(await abrirPainel(), { target: { value: "Campanha de verão" } });
    fireEvent.change(screen.getByLabelText(/^Executora/), { target: { value: "Executora Exemplo" } });
    fireEvent.change(screen.getByLabelText(/^Início/), { target: { value: "2027-03-01" } });
    fireEvent.click(screen.getByRole("button", { name: /^criar campanha$/i }));
    await waitFor(() => expect(h.criar).toHaveBeenCalled());
    const fd = h.criar.mock.calls[0][0] as FormData;
    expect(fd.get("nome")).toBe("Campanha de verão");
    expect(fd.get("executora")).toBe("Executora Exemplo");
    expect(fd.get("data_ini")).toBe("2027-03-01");
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
  });

  it("mostra o erro de cada campo e a frase geral, sem atualizar a lista", async () => {
    h.criar.mockResolvedValue({ ok: false, error: "Verifique os campos.", fieldErrors: { nome: "Informe o nome da campanha." } });
    await abrirPainel();
    fireEvent.click(screen.getByRole("button", { name: /^criar campanha$/i }));
    expect(await screen.findByText("Informe o nome da campanha.")).toBeInTheDocument();
    expect(screen.getByText("Verifique os campos.")).toBeInTheDocument();
    expect(h.refresh).not.toHaveBeenCalled();
  });
});
