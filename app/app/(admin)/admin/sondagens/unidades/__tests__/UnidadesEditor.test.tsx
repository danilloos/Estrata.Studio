import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { hachurasDe } from "@/components/sondagem/hachuras";

const { reordenar } = vi.hoisted(() => ({ reordenar: vi.fn() }));
vi.mock("../actions", () => ({
  reordenarUnidadesAction: reordenar,
  arquivarUnidadeAction: vi.fn(),
  atualizarUnidadeAction: vi.fn(),
  criarUnidadeAction: vi.fn(),
  restaurarPadraoAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { HACHURA_NOMES, UnidadesEditor } from "../UnidadesEditor";
import type { UnidadeAdmin } from "@/lib/sondagem/unidades_admin";

const un = (n: number, camadas = 0): UnidadeAdmin => ({
  id: `0000000${n}-0000-0000-0000-000000000000`,
  codigo: `u${n}`,
  nome: `Unidade ${n}`,
  ordem: n,
  grupo: "residual",
  cor_hex: "#112233",
  hachura: null,
  camadas,
});
const P = "33333333-3333-3333-3333-333333333333";

beforeEach(() => {
  reordenar.mockReset();
  reordenar.mockResolvedValue({ ok: true });
});

describe("HACHURA_NOMES", () => {
  it("todo nome (exceto sólido) é reconhecido pelo catálogo de hachuras", () => {
    for (const h of HACHURA_NOMES.filter((n) => n !== "solido")) {
      const r = hachurasDe([{ id: "a", cor_hex: "#112233", hachura: h }], "t");
      expect(r.preenchimento({ id: "a", cor_hex: "#112233", hachura: h })).toMatch(/^url\(#/);
    }
  });
});

describe("UnidadesEditor", () => {
  it("mover para baixo envia a lista completa na nova ordem", async () => {
    render(<UnidadesEditor projetoId={P} unidades={[un(1), un(2), un(3)]} />);
    fireEvent.click(screen.getByRole("button", { name: "Mover Unidade 1 para baixo" }));
    await waitFor(() => expect(reordenar).toHaveBeenCalled());
    expect(reordenar).toHaveBeenCalledWith(P, [un(2).id, un(1).id, un(3).id]);
  });

  it("falha ao salvar a ordem reverte a lista e mostra o erro", async () => {
    reordenar.mockResolvedValue({ ok: false, error: "Nada foi alterado." });
    render(<UnidadesEditor projetoId={P} unidades={[un(1), un(2)]} />);
    fireEvent.click(screen.getByRole("button", { name: "Mover Unidade 1 para baixo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Nada foi alterado.");
    const nomes = screen.getAllByTestId(/^unidade-/).map((e) => e.getAttribute("data-testid"));
    expect(nomes).toEqual(["unidade-u1", "unidade-u2"]);
  });

  it("unidade com camadas não pode ser arquivada e explica o motivo", () => {
    render(<UnidadesEditor projetoId={P} unidades={[un(1, 4), un(2)]} />);
    expect(screen.getByRole("button", { name: "Arquivar Unidade 1" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Arquivar Unidade 2" })).toBeEnabled();
    expect(screen.getByText(/Em uso por 4 camadas/)).toBeInTheDocument();
  });
});
