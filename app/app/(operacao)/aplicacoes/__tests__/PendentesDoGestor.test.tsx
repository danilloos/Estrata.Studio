import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ resolver: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/descarga/actions", () => ({ resolverAplicacaoPendenteAction: h.resolver }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));

import { PendentesDoGestor } from "../PendentesDoGestor";

const P = {
  id: "p-1", criadoPor: "u-9", criadoEm: "2026-12-10T12:00:00Z", status: "pendente" as const, justificativa: null,
  rodovia: "BR-999", kmInicial: 10, kmFinal: 11, dataAplicacao: "2026-12-09", motivo: "manutencao_corretiva",
  espessuraMm: 50, areaM2: 1000, quantidadeT: 120,
};

beforeEach(() => {
  h.resolver.mockReset().mockResolvedValue({ ok: true });
  h.refresh.mockReset();
});

describe("PendentesDoGestor (0204, fatia 6)", () => {
  it("sem pendência aberta: não mostra nada", () => {
    const { container } = render(<PendentesDoGestor pendentes={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("mostra o resumo do cadastro enviado e exige justificativa para decidir", async () => {
    render(<PendentesDoGestor pendentes={[P]} />);
    expect(screen.getByText(/BR-999/)).toBeInTheDocument();
    expect(screen.getByText(/120/)).toBeInTheDocument();
    const aceitar = screen.getByRole("button", { name: "Aceitar cadastro" });
    const descartar = screen.getByRole("button", { name: "Descartar cadastro" });
    expect(aceitar).toBeDisabled();
    expect(descartar).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Justificativa/), { target: { value: "Conferi com a obra" } });
    await act(async () => {
      fireEvent.click(aceitar);
    });
    const fd = h.resolver.mock.calls[0][1] as FormData;
    expect([fd.get("pendente_id"), fd.get("decisao"), fd.get("justificativa")]).toEqual(["p-1", "aceitar", "Conferi com a obra"]);
    expect(h.refresh).toHaveBeenCalled();
  });

  it("descartar manda a decisão descartar", async () => {
    render(<PendentesDoGestor pendentes={[P]} />);
    fireEvent.change(screen.getByLabelText(/Justificativa/), { target: { value: "Duplicada" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Descartar cadastro" }));
    });
    expect((h.resolver.mock.calls[0][1] as FormData).get("decisao")).toBe("descartar");
  });
});
