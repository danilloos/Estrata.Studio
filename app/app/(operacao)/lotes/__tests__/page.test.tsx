import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

/**
 * T-250 4a-b (DECISÃO-80): o cadastro antigo de lote (ticket digitado) sai de `/lotes`;
 * o lote nasce na usina (abrir lote) e as saídas somam a quantidade. Lotes antigos
 * continuam listados.
 */
const h = vi.hoisted(() => ({ listLotes: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getActiveObraContext: async () => ({ obraId: "o1", projetoId: "p1" }) }));
vi.mock("@/lib/lote/queries", () => ({ listLotes: h.listLotes }));
vi.mock("../LoteListagem", () => ({
  LoteListagem: (p: { rows: { id: string }[] }) => <ul data-testid="lote-listagem">{p.rows.map((r) => <li key={r.id}>{r.id}</li>)}</ul>,
}));

import LotesPage from "../page";

describe("/lotes", () => {
  it("lista os lotes (antigos inclusive) e não oferece mais o cadastro por ticket digitado", async () => {
    h.listLotes.mockResolvedValue({ rows: [{ id: "lote-antigo" }], total: 1 });
    render(await LotesPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByText("lote-antigo")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /novo lote/i })).toBeNull();
    expect(screen.getByText(/abra o lote na tela da usina/i)).toBeInTheDocument();
  });
});
