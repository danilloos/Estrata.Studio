import { describe, it, expect, vi, afterEach } from "vitest";
import { dividirEmPedacos, urlRawBt, imprimirBluetooth, suportaBluetooth, TAMANHO_PEDACO } from "../bluetooth";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("envio para a térmica (T-250 fatia 8)", () => {
  it("divide os bytes em pedaços de até 100", () => {
    const b = Uint8Array.from({ length: 250 }, (_, i) => i % 256);
    const p = dividirEmPedacos(b);
    expect(p.map((x) => x.length)).toEqual([TAMANHO_PEDACO, TAMANHO_PEDACO, 50]);
    expect(Array.from(p[2])).toEqual(Array.from(b.slice(200)));
  });

  it("link do RawBT leva os bytes em base64", () => {
    expect(urlRawBt(Uint8Array.from([0x1b, 0x40, 0x41]))).toBe("rawbt:base64,G0BB");
  });

  it("sem Web Bluetooth (iPhone, Firefox) não oferece impressão direta", () => {
    vi.stubGlobal("navigator", {});
    expect(suportaBluetooth()).toBe(false);
  });

  it("acha a característica que aceita escrita e envia tudo, em ordem", async () => {
    const escritos: number[][] = [];
    const escrita = {
      properties: { write: false, writeWithoutResponse: true },
      writeValueWithoutResponse: vi.fn(async (v: Uint8Array) => {
        escritos.push(Array.from(v));
      }),
      writeValue: vi.fn(),
    };
    const leitura = { properties: { write: false, writeWithoutResponse: false } };
    const servico = { getCharacteristics: vi.fn(async () => [leitura, escrita]) };
    const disconnect = vi.fn();
    const gatt = {
      connect: vi.fn(async () => gatt),
      getPrimaryServices: vi.fn(async () => [servico]),
      disconnect,
      connected: true,
    };
    const requestDevice = vi.fn(async () => ({ name: "PT-210", gatt }));
    vi.stubGlobal("navigator", { bluetooth: { requestDevice } });

    const bytes = Uint8Array.from({ length: 150 }, (_, i) => i % 256);
    const nome = await imprimirBluetooth(bytes);

    expect(nome).toBe("PT-210");
    expect(requestDevice).toHaveBeenCalledWith(expect.objectContaining({ acceptAllDevices: true }));
    expect(escritos.flat()).toEqual(Array.from(bytes));
    expect(disconnect).toHaveBeenCalled();
  });

  it("impressora sem característica de escrita dá erro claro e desconecta", async () => {
    const gatt = {
      connect: vi.fn(async () => gatt),
      getPrimaryServices: vi.fn(async () => [{ getCharacteristics: async () => [{ properties: { write: false, writeWithoutResponse: false } }] }]),
      disconnect: vi.fn(),
      connected: true,
    };
    vi.stubGlobal("navigator", { bluetooth: { requestDevice: async () => ({ name: "X", gatt }) } });
    await expect(imprimirBluetooth(Uint8Array.from([1]))).rejects.toThrow(/não aceita impressão/);
    expect(gatt.disconnect).toHaveBeenCalled();
  });
});
