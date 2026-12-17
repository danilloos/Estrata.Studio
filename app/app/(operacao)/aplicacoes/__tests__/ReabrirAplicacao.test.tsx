import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ reabrir: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/descarga/actions", () => ({ reabrirAplicacaoAction: h.reabrir }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));

import { ReabrirAplicacao } from "../[id]/ReabrirAplicacao";

beforeEach(() => {
  h.reabrir.mockReset().mockResolvedValue({ ok: true });
  h.refresh.mockReset();
});

describe("ReabrirAplicacao (0204, P5)", () => {
  it("pede a justificativa e só envia com ela preenchida", async () => {
    render(<ReabrirAplicacao aplicacaoId="a-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Reabrir aplicação" }));
    const confirmar = screen.getByRole("button", { name: "Confirmar reabertura" });
    expect(confirmar).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Justificativa/), { target: { value: "Área medida errada" } });
    expect(confirmar).toBeEnabled();
    await act(async () => {
      fireEvent.click(confirmar);
    });
    const fd = h.reabrir.mock.calls[0][1] as FormData;
    expect([fd.get("aplicacao_id"), fd.get("justificativa")]).toEqual(["a-1", "Área medida errada"]);
    expect(h.refresh).toHaveBeenCalled();
  });

  it("mostra o erro devolvido pela action e não recarrega", async () => {
    h.reabrir.mockResolvedValue({ ok: false, error: "Só o gestor ou o administrador faz isto." });
    render(<ReabrirAplicacao aplicacaoId="a-1" />);
    fireEvent.click(screen.getByRole("button", { name: "Reabrir aplicação" }));
    fireEvent.change(screen.getByLabelText(/Justificativa/), { target: { value: "x" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Confirmar reabertura" }));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(/só o gestor/i);
    expect(h.refresh).not.toHaveBeenCalled();
  });
});
