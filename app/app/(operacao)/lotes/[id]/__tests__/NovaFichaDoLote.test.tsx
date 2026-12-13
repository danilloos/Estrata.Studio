import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const criarFichaDoLoteAction = vi.hoisted(() => vi.fn());
const push = vi.hoisted(() => vi.fn());
vi.mock("../actions_ficha", () => ({ criarFichaDoLoteAction }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

import { NovaFichaDoLote } from "../NovaFichaDoLote";

const LOTE = "22222222-2222-2222-2222-222222222222";

beforeEach(() => {
  criarFichaDoLoteAction.mockReset();
  push.mockReset();
});

describe("NovaFichaDoLote (T-227 S4.8)", () => {
  it("mostra só os botões FE20 e FE22", () => {
    render(<NovaFichaDoLote loteId={LOTE} />);
    expect(screen.getByRole("button", { name: "+ Ficha FE20" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "+ Ficha FE22" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /FE18/ })).toBeNull();
  });

  it("cria a ficha ligada ao lote e leva à ficha nova", async () => {
    criarFichaDoLoteAction.mockResolvedValue({ ok: true, fichaId: "ficha-9" });
    render(<NovaFichaDoLote loteId={LOTE} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Ficha FE20" }));
    await waitFor(() => expect(criarFichaDoLoteAction).toHaveBeenCalledWith(LOTE, "FE20"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/fichas/ficha-9"));
  });

  it("mostra o erro e não navega", async () => {
    criarFichaDoLoteAction.mockResolvedValue({ ok: false, error: "FE22 não está habilitada para esta obra." });
    render(<NovaFichaDoLote loteId={LOTE} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Ficha FE22" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("FE22 não está habilitada para esta obra.");
    expect(push).not.toHaveBeenCalled();
  });
});
