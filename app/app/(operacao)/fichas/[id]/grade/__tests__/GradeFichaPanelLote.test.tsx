/**
 * GradeFichaPanel — seletor de lote para FE20/FE22 (T-227 S4.8, DECISÃO-66).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { FichaDetalheRow } from "@/lib/ficha/schema";

vi.mock("../GradeFicha", () => ({ GradeFicha: () => null }));
const updateFichaLoteActionMock = vi.fn();
vi.mock("../actions", () => ({
  updateFichaBodyAction: vi.fn(),
  updateFichaLoteAction: (...a: unknown[]) => updateFichaLoteActionMock(...a),
}));
vi.mock("@/components/fichas/GradeSidebar", () => ({ GradeSidebar: () => null }));
vi.mock("@/components/fichas/GradeActionBar", () => ({ GradeActionBar: () => null }));
vi.mock("../../EquipamentosDaFicha", () => ({ EquipamentosDaFicha: () => null }));
vi.mock("@/lib/hooks/useFichaAutoSave", () => ({
  useFichaAutoSave: () => ({ status: "idle", lastSavedAt: null, lastError: null, versao: null, flush: vi.fn() }),
}));

import { GradeFichaPanel } from "../GradeFichaPanel";

const LOTES = [
  { id: "l1", rotulo: "S4-PV-001" },
  { id: "l2", rotulo: "S4-PV-002" },
];

function ficha(fe: string, extra: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    fe_code: fe,
    variante: null,
    status: "rascunho",
    obra: "Obra",
    atributos: {},
    resultado_bruto: {},
    lote_usinagem_id: null,
    ...extra,
  } as unknown as FichaDetalheRow;
}

describe("GradeFichaPanel — campo Lote", () => {
  beforeEach(() => updateFichaLoteActionMock.mockReset().mockResolvedValue({ ok: true }));

  it("FE20 mostra o seletor só com os lotes recebidos e a opção 'Sem lote'", () => {
    render(<GradeFichaPanel ficha={ficha("FE20")} lotesOpcoes={LOTES} />);
    const sel = screen.getByLabelText(/Lote de usinagem/i) as HTMLSelectElement;
    expect([...sel.options].map((o) => o.text)).toEqual(["Sem lote", "S4-PV-001", "S4-PV-002"]);
  });

  it("FE22 também mostra o seletor", () => {
    render(<GradeFichaPanel ficha={ficha("FE22")} lotesOpcoes={LOTES} />);
    expect(screen.getByLabelText(/Lote de usinagem/i)).toBeInTheDocument();
  });

  it("FE18 não mostra o campo", () => {
    render(<GradeFichaPanel ficha={ficha("FE18")} lotesOpcoes={LOTES} />);
    expect(screen.queryByLabelText(/Lote de usinagem/i)).toBeNull();
  });

  it("escolher o lote chama a action com ficha e lote", async () => {
    render(<GradeFichaPanel ficha={ficha("FE20")} lotesOpcoes={LOTES} />);
    fireEvent.change(screen.getByLabelText(/Lote de usinagem/i), { target: { value: "l2" } });
    await waitFor(() =>
      expect(updateFichaLoteActionMock).toHaveBeenCalledWith("11111111-1111-1111-1111-111111111111", "l2")
    );
  });

  it("mostra o erro devolvido pela action", async () => {
    updateFichaLoteActionMock.mockResolvedValue({ ok: false, error: "Lote não encontrado nesta obra." });
    render(<GradeFichaPanel ficha={ficha("FE20")} lotesOpcoes={LOTES} />);
    fireEvent.change(screen.getByLabelText(/Lote de usinagem/i), { target: { value: "l1" } });
    expect(await screen.findByText("Lote não encontrado nesta obra.")).toBeInTheDocument();
  });

  it("S4.10: seletor fica desabilitado enquanto a action roda", async () => {
    let liberar: (v: unknown) => void = () => {};
    updateFichaLoteActionMock.mockReturnValue(new Promise((res) => (liberar = res)));
    render(<GradeFichaPanel ficha={ficha("FE20")} lotesOpcoes={LOTES} />);
    const sel = screen.getByLabelText(/Lote de usinagem/i);
    fireEvent.change(sel, { target: { value: "l1" } });
    await waitFor(() => expect(sel).toBeDisabled());
    liberar({ ok: true });
    await waitFor(() => expect(sel).not.toBeDisabled());
  });

  it("S4.10: falha volta para o último lote CONFIRMADO, não para o da closure", async () => {
    render(<GradeFichaPanel ficha={ficha("FE20")} lotesOpcoes={LOTES} />);
    const sel = screen.getByLabelText(/Lote de usinagem/i) as HTMLSelectElement;
    fireEvent.change(sel, { target: { value: "l1" } });
    await waitFor(() => expect(sel).not.toBeDisabled());
    expect(sel.value).toBe("l1");
    updateFichaLoteActionMock.mockResolvedValue({ ok: false, error: "falhou" });
    fireEvent.change(sel, { target: { value: "l2" } });
    await screen.findByText("falhou");
    expect(sel.value).toBe("l1");
  });

  it("S4.11: prop lote_usinagem_id nova ressincroniza o seletor", () => {
    const { rerender } = render(<GradeFichaPanel ficha={ficha("FE20", { lote_usinagem_id: "l1" })} lotesOpcoes={LOTES} />);
    const sel = screen.getByLabelText(/Lote de usinagem/i) as HTMLSelectElement;
    expect(sel.value).toBe("l1");
    rerender(<GradeFichaPanel ficha={ficha("FE20", { lote_usinagem_id: "l2" })} lotesOpcoes={LOTES} />);
    expect(sel.value).toBe("l2");
  });

  it("ficha terminal: seletor desabilitado", () => {
    render(<GradeFichaPanel ficha={ficha("FE20", { status: "validado", lote_usinagem_id: "l1" })} lotesOpcoes={LOTES} />);
    expect(screen.getByLabelText(/Lote de usinagem/i)).toBeDisabled();
  });
});
