import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { derivarGeometriaFaixa } from "../geometria";

function cliente(linha: unknown, ponto: unknown) {
  return {
    rpc: vi.fn((nome: string) =>
      Promise.resolve({ data: nome === "malha_linha" ? linha : ponto, error: null })
    ),
  } as unknown as Parameters<typeof derivarGeometriaFaixa>[0];
}

const LINHA = { type: "LineString", coordinates: [[-39.1, -9.1], [-39.2, -9.2]] };

describe("T-169 f7 derivarGeometriaFaixa (§5)", () => {
  it("ponto do marco → lat/lng dele", async () => {
    const g = await derivarGeometriaFaixa(cliente(LINHA, { type: "Point", coordinates: [-39, -9] }), "p", "BR-116/BA", 10, 20);
    expect([g.latitude, g.longitude]).toEqual([-9, -39]);
  });

  it("km inicial antes do 1º marco → ponto = início da linha (regra do trigger 0086)", async () => {
    const g = await derivarGeometriaFaixa(cliente(LINHA, null), "p", "BR-116/BA", 24.7, 30);
    expect(g.ponto).toEqual({ type: "Point", coordinates: [-39.1, -9.1] });
    expect([g.latitude, g.longitude]).toEqual([-9.1, -39.1]);
  });

  it("sem linha e sem ponto → tudo null (caller vira erro 'Não há malha')", async () => {
    const g = await derivarGeometriaFaixa(cliente(null, null), "p", "BR-116/BA", 999, 999);
    expect(g).toEqual({ linha: null, ponto: null, latitude: null, longitude: null });
  });
});
