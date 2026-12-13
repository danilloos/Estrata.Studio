import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { SondagemListRow } from "@/lib/sondagem/schema";
import { SondagemListagem } from "../SondagemListagem";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const furo = (id: string, codigo: string): SondagemListRow => ({
  id, codigo, km: 1, tipo: "spt", status: "rascunho", executora: "X", data_fim: "2026-03-10",
  rodovia: "BR-116/BA", lado: null, prof_final_m: 12, cota_boca_m: null, cota_origem: null, origem_dado: "concessao",
  longitude: -41.5, latitude: -12.25,
});
const ROWS = [furo("a", "SP-01"), furo("b", "SP-02")];

beforeEach(() => push.mockReset());

describe("SondagemListagem — balão pelo teclado", () => {
  it("foco numa linha destaca o furo; sair do foco limpa", () => {
    const onDestacar = vi.fn();
    render(<SondagemListagem rows={ROWS} selecionados={new Set()} onAlternar={vi.fn()} onDestacar={onDestacar} />);
    const linha = screen.getByText("SP-02").closest("tr") as HTMLElement;
    fireEvent.focus(linha);
    expect(onDestacar).toHaveBeenLastCalledWith("b");
    fireEvent.blur(linha);
    expect(onDestacar).toHaveBeenLastCalledWith(null);
  });

  it("foco na caixa de seleção da linha também destaca o furo", () => {
    const onDestacar = vi.fn();
    render(<SondagemListagem rows={ROWS} selecionados={new Set()} onAlternar={vi.fn()} onDestacar={onDestacar} />);
    fireEvent.focus(screen.getByLabelText("Selecionar SP-01 para o perfil longitudinal"));
    expect(onDestacar).toHaveBeenLastCalledWith("a");
  });

  it("Enter na linha continua abrindo o detalhe e clique também", () => {
    render(<SondagemListagem rows={ROWS} selecionados={new Set()} onAlternar={vi.fn()} onDestacar={vi.fn()} />);
    const linha = screen.getByText("SP-02").closest("tr") as HTMLElement;
    fireEvent.keyDown(linha, { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/sondagens/b");
    fireEvent.click(screen.getByText("SP-01"));
    expect(push).toHaveBeenCalledWith("/sondagens/a");
  });

  it("sem onDestacar nada quebra", () => {
    render(<SondagemListagem rows={ROWS} selecionados={new Set()} onAlternar={vi.fn()} />);
    fireEvent.focus(screen.getByText("SP-02").closest("tr") as HTMLElement);
    expect(screen.getByText("SP-02")).toBeInTheDocument();
  });
});
