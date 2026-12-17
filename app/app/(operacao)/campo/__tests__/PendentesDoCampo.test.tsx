import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const h = vi.hoisted(() => ({ listar: vi.fn(), podeGerir: vi.fn() }));
vi.mock("@/lib/auth", () => ({
  getActiveObraContext: async () => ({ obraId: "o-1" }),
  podeGerirAplicacao: h.podeGerir,
}));
vi.mock("@/lib/descarga/queries", () => ({ listAplicacoesPendentes: h.listar }));

import { PendentesDoCampo } from "../PendentesDoCampo";

const base = { id: "p", criadoPor: "u", criadoEm: "2026-12-10T12:00:00Z", rodovia: "BR-999", kmInicial: 10, kmFinal: 11 };

beforeEach(() => {
  h.listar.mockReset().mockResolvedValue([]);
  h.podeGerir.mockReset().mockResolvedValue(false);
});

describe("PendentesDoCampo (0204, fatia 6)", () => {
  it("sem cadastro enviado: nada", async () => {
    const { container } = render(await PendentesDoCampo());
    expect(container).toBeEmptyDOMElement();
  });

  it("gestor não vê o aviso do apontador (ele decide na tela de aplicações)", async () => {
    h.podeGerir.mockResolvedValue(true);
    h.listar.mockResolvedValue([{ ...base, status: "pendente", justificativa: null }]);
    const { container } = render(await PendentesDoCampo());
    expect(container).toBeEmptyDOMElement();
  });

  it("apontador: avisa que o cadastro espera o gestor e mostra a justificativa do descartado", async () => {
    h.listar.mockResolvedValue([
      { ...base, id: "p1", status: "pendente", justificativa: null },
      { ...base, id: "p2", status: "descartada", justificativa: "Duplicada" },
      { ...base, id: "p3", status: "aceita", justificativa: "Ok" },
    ]);
    render(await PendentesDoCampo());
    expect(h.listar).toHaveBeenCalledWith("o-1", false);
    expect(screen.getByRole("status")).toHaveTextContent(/aguarda.*gestor/i);
    expect(screen.getByText(/descartado.*Duplicada/is)).toBeInTheDocument();
    expect(screen.getByText(/aceito/i)).toBeInTheDocument();
  });
});
