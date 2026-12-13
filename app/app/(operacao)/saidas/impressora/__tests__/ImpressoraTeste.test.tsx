import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const imprimirBluetoothMock = vi.fn();
let temBluetooth = true;
let android = true;
vi.mock("@/lib/impressao/bluetooth", () => ({
  imprimirBluetooth: (b: Uint8Array) => imprimirBluetoothMock(b),
  suportaBluetooth: () => temBluetooth,
  ehAndroid: () => android,
  urlRawBt: () => "rawbt:base64,AAA",
}));

import { ImpressoraTeste } from "../ImpressoraTeste";

beforeEach(() => {
  imprimirBluetoothMock.mockReset();
  temBluetooth = true;
  android = true;
});
afterEach(() => vi.restoreAllMocks());

describe("página de teste da impressora (T-250 fatia 8, L9)", () => {
  it("imprime o ticket de exemplo por Bluetooth e diz em qual aparelho", async () => {
    imprimirBluetoothMock.mockResolvedValue("PT-210");
    render(<ImpressoraTeste base="https://app.test" />);
    fireEvent.click(screen.getByRole("button", { name: /imprimir teste por bluetooth/i }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/enviado para PT-210/i));
    const bytes = imprimirBluetoothMock.mock.calls[0][0] as Uint8Array;
    expect(Array.from(bytes, (c) => String.fromCharCode(c)).join("")).toContain("TESTE-0001");
  });

  it("mostra o erro em frase quando a impressão falha", async () => {
    imprimirBluetoothMock.mockRejectedValue(new Error("Esta impressora não aceita impressão por Bluetooth do navegador. Tente pelo RawBT."));
    render(<ImpressoraTeste base="https://app.test" />);
    fireEvent.click(screen.getByRole("button", { name: /imprimir teste por bluetooth/i }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/tente pelo rawbt/i));
  });

  it("usuário que fecha a lista de aparelhos não vê erro", async () => {
    imprimirBluetoothMock.mockRejectedValue(Object.assign(new Error("User cancelled"), { name: "NotFoundError" }));
    render(<ImpressoraTeste base="https://app.test" />);
    fireEvent.click(screen.getByRole("button", { name: /imprimir teste por bluetooth/i }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/nenhuma impressora escolhida/i));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("sem Web Bluetooth (iPhone) explica e não mostra o botão de Bluetooth", () => {
    temBluetooth = false;
    android = false;
    render(<ImpressoraTeste base="https://app.test" />);
    expect(screen.queryByRole("button", { name: /bluetooth/i })).toBeNull();
    expect(screen.getByText(/neste aparelho não dá para imprimir/i)).toBeInTheDocument();
  });

  it("no Android oferece o RawBT como ponte", () => {
    render(<ImpressoraTeste base="https://app.test" />);
    expect(screen.getByRole("link", { name: /imprimir pelo rawbt/i })).toHaveAttribute("href", "rawbt:base64,AAA");
  });
});
