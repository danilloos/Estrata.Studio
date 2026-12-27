import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CorrigirMoldagem } from "../CorrigirMoldagem";

const corrigirMock = vi.fn();
vi.mock("@/lib/concreto/actions", () => ({
  corrigirMoldagemAction: (prev: unknown, fd: FormData) => corrigirMock(prev, fd),
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh }) }));

const moldagem = {
  id: "m1",
  peca: "Laje do bloco B",
  dataMoldagem: "2026-12-01",
  horaMoldagem: "08:30",
  fckMpa: "30",
  notaFiscal: "NF 77",
  observacao: "",
};
const cilindros = [
  { numero: 1, codigo: "CPC-0001-1", idade: 7 },
  { numero: 2, codigo: "CPC-0001-2", idade: 28 },
];

function abrir() {
  render(<CorrigirMoldagem moldagem={moldagem} cilindros={cilindros} defaultOpen />);
}

describe("CorrigirMoldagem", () => {
  beforeEach(() => {
    corrigirMock.mockReset();
    refresh.mockReset();
  });

  it("abre com os valores de hoje e uma idade por cilindro, sem linha para adicionar ou remover", () => {
    abrir();
    expect((screen.getByTestId("moldagem-peca") as HTMLInputElement).value).toBe("Laje do bloco B");
    expect((screen.getByTestId("moldagem-data") as HTMLInputElement).value).toBe("2026-12-01");
    expect((screen.getByTestId("moldagem-fck") as HTMLInputElement).value).toBe("30");
    const idades = screen.getAllByTestId("corrigir-idade") as HTMLInputElement[];
    expect(idades.map((i) => i.value)).toEqual(["7", "28"]);
    expect(screen.getByText("CPC-0001-1")).toBeTruthy();
    expect(screen.queryByTestId("moldagem-add-cilindro")).toBeNull();
    expect(screen.getByLabelText(/Motivo da correção/)).toBeTruthy();
  });

  it("envia a moldagem, a idade de cada cilindro por número e o motivo", async () => {
    corrigirMock.mockResolvedValue({ ok: true });
    abrir();
    fireEvent.change(screen.getByTestId("moldagem-data"), { target: { value: "2026-12-05" } });
    fireEvent.change(screen.getAllByTestId("corrigir-idade")[1], { target: { value: "14" } });
    fireEvent.change(screen.getByTestId("corrigir-motivo"), { target: { value: "Data digitada errada" } });
    fireEvent.submit(screen.getByTestId("corrigir-form"));
    await waitFor(() => expect(corrigirMock).toHaveBeenCalledTimes(1));
    const fd = corrigirMock.mock.calls[0][1] as FormData;
    expect(fd.get("moldagemId")).toBe("m1");
    expect(fd.get("dataMoldagem")).toBe("2026-12-05");
    expect(fd.get("idade_1")).toBe("7");
    expect(fd.get("idade_2")).toBe("14");
    expect(fd.get("motivo")).toBe("Data digitada errada");
  });

  it("no sucesso atualiza a página e lembra de imprimir as etiquetas de novo, com o link", async () => {
    corrigirMock.mockResolvedValue({ ok: true });
    abrir();
    fireEvent.change(screen.getByTestId("corrigir-motivo"), { target: { value: "Motivo" } });
    fireEvent.submit(screen.getByTestId("corrigir-form"));
    const lembrete = await screen.findByTestId("corrigir-lembrete");
    expect(lembrete.textContent).toMatch(/imprima as etiquetas de novo/i);
    expect(screen.getByRole("link", { name: /imprimir etiquetas/i }).getAttribute("href")).toBe("/etiquetas/concreto?moldagem=m1");
    expect(refresh).toHaveBeenCalled();
  });

  it("recusa mostra a frase e o erro por campo, e não mostra o lembrete", async () => {
    corrigirMock.mockResolvedValue({ ok: false, error: "Verifique os campos.", fieldErrors: { motivo: "Informe o motivo da correção." } });
    abrir();
    fireEvent.submit(screen.getByTestId("corrigir-form"));
    expect((await screen.findByTestId("corrigir-erro")).textContent).toBe("Verifique os campos.");
    expect(screen.getByText("Informe o motivo da correção.")).toBeTruthy();
    expect(screen.queryByTestId("corrigir-lembrete")).toBeNull();
  });
});
