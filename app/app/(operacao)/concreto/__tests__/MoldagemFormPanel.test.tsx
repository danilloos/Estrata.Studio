import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MoldagemFormPanel } from "../MoldagemFormPanel";

const criarMock = vi.fn();
vi.mock("@/lib/concreto/actions", () => ({
  criarMoldagemAction: (prev: unknown, fd: FormData) => criarMock(prev, fd),
}));

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock, refresh: vi.fn() }) }));

function preencher() {
  fireEvent.change(screen.getByTestId("moldagem-peca"), { target: { value: "Laje do bloco B" } });
  fireEvent.change(screen.getByTestId("moldagem-data"), { target: { value: "2026-03-10" } });
  fireEvent.change(screen.getByTestId("moldagem-fck"), { target: { value: "30" } });
}

describe("MoldagemFormPanel", () => {
  beforeEach(() => {
    criarMock.mockReset();
    pushMock.mockReset();
  });

  it("começa com uma linha de cilindro sem idade preenchida", () => {
    render(<MoldagemFormPanel defaultOpen />);
    const idades = screen.getAllByTestId("moldagem-idade");
    expect(idades).toHaveLength(1);
    expect((idades[0] as HTMLInputElement).value).toBe("");
  });

  it("adiciona e remove linhas de cilindro, sempre com pelo menos uma", () => {
    render(<MoldagemFormPanel defaultOpen />);
    fireEvent.click(screen.getByTestId("moldagem-add-cilindro"));
    fireEvent.click(screen.getByTestId("moldagem-add-cilindro"));
    expect(screen.getAllByTestId("moldagem-idade")).toHaveLength(3);
    fireEvent.click(screen.getAllByTestId("moldagem-remover-cilindro")[0]);
    expect(screen.getAllByTestId("moldagem-idade")).toHaveLength(2);
    fireEvent.click(screen.getAllByTestId("moldagem-remover-cilindro")[0]);
    expect(screen.getAllByTestId("moldagem-idade")).toHaveLength(1);
    expect(screen.queryByTestId("moldagem-remover-cilindro")).toBeNull();
  });

  it("envia uma idade por cilindro, na ordem das linhas", async () => {
    criarMock.mockResolvedValue({ ok: true, id: "m-1", codigo: "CPC-0001" });
    render(<MoldagemFormPanel defaultOpen />);
    preencher();
    fireEvent.click(screen.getByTestId("moldagem-add-cilindro"));
    const idades = screen.getAllByTestId("moldagem-idade");
    fireEvent.change(idades[0], { target: { value: "7" } });
    fireEvent.change(idades[1], { target: { value: "28" } });
    fireEvent.submit(screen.getByTestId("moldagem-form"));
    await waitFor(() => expect(criarMock).toHaveBeenCalledTimes(1));
    const fd = criarMock.mock.calls[0][1] as FormData;
    expect(fd.getAll("idades")).toEqual(["7", "28"]);
    expect(fd.get("peca")).toBe("Laje do bloco B");
    expect(fd.get("fckMpa")).toBe("30");
  });

  it("no sucesso leva à página da moldagem", async () => {
    criarMock.mockResolvedValue({ ok: true, id: "m-1", codigo: "CPC-0001" });
    render(<MoldagemFormPanel defaultOpen />);
    preencher();
    fireEvent.change(screen.getByTestId("moldagem-idade"), { target: { value: "7" } });
    fireEvent.submit(screen.getByTestId("moldagem-form"));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/concreto/m-1"));
  });

  it("mostra o erro de campo e o erro geral, e não sai da tela", async () => {
    criarMock.mockResolvedValue({ ok: false, error: "Verifique os campos.", fieldErrors: { peca: "Informe a peça concretada." } });
    render(<MoldagemFormPanel defaultOpen />);
    fireEvent.submit(screen.getByTestId("moldagem-form"));
    expect(await screen.findByText("Informe a peça concretada.")).toBeTruthy();
    expect(screen.getByText("Verifique os campos.")).toBeTruthy();
    expect(pushMock).not.toHaveBeenCalled();
  });
});
