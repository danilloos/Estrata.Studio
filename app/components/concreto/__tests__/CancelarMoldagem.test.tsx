import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CancelarMoldagem } from "../CancelarMoldagem";

const cancelarMock = vi.fn();
vi.mock("@/lib/concreto/actions", () => ({ cancelarMoldagemAction: (id: string, motivo: string) => cancelarMock(id, motivo) }));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

describe("CancelarMoldagem", () => {
  beforeEach(() => {
    cancelarMock.mockReset();
    refresh.mockReset();
  });

  it("o diálogo diz o efeito: sai da lista, fica no histórico, o código não volta e não se apaga", () => {
    render(<CancelarMoldagem moldagemId="m1" codigo="CPC-0001" />);
    fireEvent.click(screen.getByTestId("cancelar-moldagem"));
    const texto = screen.getByRole("dialog").textContent ?? "";
    expect(texto).toContain("CPC-0001");
    expect(texto).toMatch(/sai da lista/i);
    expect(texto).toMatch(/histórico/i);
    expect(texto).toMatch(/código não volta/i);
    expect(screen.getByText("Motivo do cancelamento")).toBeTruthy();
  });

  it("confirma com o motivo digitado, atualiza a página e fecha", async () => {
    cancelarMock.mockResolvedValue({ ok: true });
    render(<CancelarMoldagem moldagemId="m1" codigo="CPC-0001" />);
    fireEvent.click(screen.getByTestId("cancelar-moldagem"));
    fireEvent.change(screen.getByRole("dialog").querySelector("textarea")!, { target: { value: "Cadastrada por engano" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar a moldagem" }));
    await waitFor(() => expect(cancelarMock).toHaveBeenCalledWith("m1", "Cadastrada por engano"));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("recusa do servidor fica no diálogo, junto do campo", async () => {
    cancelarMock.mockResolvedValue({ ok: false, error: "Solte o cilindro antes." });
    render(<CancelarMoldagem moldagemId="m1" codigo="CPC-0001" />);
    fireEvent.click(screen.getByTestId("cancelar-moldagem"));
    fireEvent.change(screen.getByRole("dialog").querySelector("textarea")!, { target: { value: "Engano" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar a moldagem" }));
    expect(await screen.findByText("Solte o cilindro antes.")).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });
});
