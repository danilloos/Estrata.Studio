import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { DefinirCodigoUsina } from "../DefinirCodigoUsina";

const definirMock = vi.fn();
const sugerirMock = vi.fn();
vi.mock("@/lib/usina/actions", () => ({
  definirCodigoUsinaAction: (id: string, c: string) => definirMock(id, c),
  sugerirCodigoUsinaAction: (b: string) => sugerirMock(b),
}));
const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock }) }));

describe("DefinirCodigoUsina (T-250)", () => {
  beforeEach(() => {
    definirMock.mockReset();
    refreshMock.mockReset();
    definirMock.mockResolvedValue({ ok: true, id: "u-1" });
    sugerirMock.mockReset();
    sugerirMock.mockImplementation(async (base: string) => base);
  });

  it("mostra a sugestão como placeholder", () => {
    render(<DefinirCodigoUsina usinaId="u-1" nome="Usina Central Sul" />);
    expect(screen.getByLabelText("Código da usina")).toHaveAttribute("placeholder", "CENSUL");
  });

  it("Usar sugestão preenche o campo", async () => {
    render(<DefinirCodigoUsina usinaId="u-1" nome="Usina Central Sul" />);
    fireEvent.click(screen.getByRole("button", { name: "Usar sugestão" }));
    await waitFor(() => expect(screen.getByLabelText("Código da usina")).toHaveValue("CENSUL"));
  });

  it("T-250.3b: a sugestão vem do banco e já é um código LIVRE no sistema", async () => {
    sugerirMock.mockResolvedValue("CENSU2");
    render(<DefinirCodigoUsina usinaId="u-1" nome="Usina Central Sul" />);
    fireEvent.click(screen.getByRole("button", { name: "Usar sugestão" }));
    await waitFor(() => expect(screen.getByLabelText("Código da usina")).toHaveValue("CENSU2"));
    expect(sugerirMock).toHaveBeenCalledWith("CENSUL");
  });

  it("T-250.3b: se a consulta falha, usa a sugestão local", async () => {
    sugerirMock.mockRejectedValue(new Error("rede"));
    render(<DefinirCodigoUsina usinaId="u-1" nome="Usina Central Sul" />);
    fireEvent.click(screen.getByRole("button", { name: "Usar sugestão" }));
    await waitFor(() => expect(screen.getByLabelText("Código da usina")).toHaveValue("CENSUL"));
  });

  it("sugestão inválida (menos de 3 letras): Usar sugestão fica desabilitado", () => {
    render(<DefinirCodigoUsina usinaId="u-1" nome="AB" />);
    expect(screen.getByRole("button", { name: "Usar sugestão" })).toBeDisabled();
  });

  it("Salvar envia o código normalizado e atualiza a tela", async () => {
    render(<DefinirCodigoUsina usinaId="u-1" nome="Usina Central Sul" />);
    fireEvent.change(screen.getByLabelText("Código da usina"), { target: { value: "ab-12" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(definirMock).toHaveBeenCalledWith("u-1", "AB12"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("Salvar fica desabilitado enquanto o código não tem 3 a 6 letras ou números", () => {
    render(<DefinirCodigoUsina usinaId="u-1" nome="Usina Central Sul" />);
    const salvar = screen.getByRole("button", { name: "Salvar" });
    expect(salvar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Código da usina"), { target: { value: "AB" } });
    expect(salvar).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Código da usina"), { target: { value: "ABC" } });
    expect(salvar).not.toBeDisabled();
  });

  it("action que lança: mostra 'Falha ao definir o código.' e reabilita o botão", async () => {
    definirMock.mockRejectedValue(new Error("rede"));
    render(<DefinirCodigoUsina usinaId="u-1" nome="Usina Central Sul" />);
    fireEvent.change(screen.getByLabelText("Código da usina"), { target: { value: "ABC" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Falha ao definir o código.");
    expect(screen.getByRole("button", { name: "Salvar" })).not.toBeDisabled();
  });

  it("código repetido: mostra a mensagem e não atualiza", async () => {
    definirMock.mockResolvedValue({ ok: false, error: "Código já usado no sistema; sugestão: REP02" });
    render(<DefinirCodigoUsina usinaId="u-1" nome="Usina Central Sul" />);
    fireEvent.change(screen.getByLabelText("Código da usina"), { target: { value: "REP01" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Código já usado no sistema; sugestão: REP02");
    expect(refreshMock).not.toHaveBeenCalled();
  });
});
