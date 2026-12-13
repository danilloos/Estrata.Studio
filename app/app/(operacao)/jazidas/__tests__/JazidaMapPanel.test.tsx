import { describe, it, expect, vi } from "vitest";

vi.mock("maplibre-gl", () => ({ default: { Map: class {}, Marker: class {} } }));

import { pontosComGeo, pontoTemHorizonteAproveitavel } from "../JazidaMapPanel";
import type { PontoColetaRow } from "@/lib/jazida/schema";

function makePonto(overrides: Partial<PontoColetaRow> = {}): PontoColetaRow {
  return {
    id: "p-1",
    jazida_id: "j-1",
    codigo: "AM 01",
    data_coleta: "2026-05-12",
    etapa: "etapa_2",
    campanha: null,
    tipo_ponto: null,
    latitude: -19,
    longitude: -41,
    profundidade_m: null,
    nivel_agua_m: null,
    observacao: null,
    malha_id: null,
    papel_malha: null,
    camadas: [],
    fotos: [],
    ...overrides,
  };
}

describe("pontosComGeo", () => {
  it("filtra coords não finitas", () => {
    const pontos = [
      makePonto(),
      makePonto({ id: "p-2", latitude: NaN, longitude: -41 }),
      makePonto({ id: "p-3", latitude: -19, longitude: Number.POSITIVE_INFINITY }),
    ];
    expect(pontosComGeo(pontos).map((p) => p.id)).toEqual(["p-1"]);
  });
});

describe("pontoTemHorizonteAproveitavel", () => {
  it("true quando alguma camada é aproveitável", () => {
    const ponto = makePonto({
      camadas: [
        {
          id: "c-1",
          ponto_coleta_id: "p-1",
          ordem: 1,
          cota_inicial_m: 0,
          cota_final_m: 0.5,
          espessura_m: 0.5,
          horizonte_aproveitavel: false,
          descricao: "Solo orgânico",
        },
        {
          id: "c-2",
          ponto_coleta_id: "p-1",
          ordem: 2,
          cota_inicial_m: 0.5,
          cota_final_m: 1.5,
          espessura_m: 1,
          horizonte_aproveitavel: true,
          descricao: "Cascalho",
        },
      ],
    });
    expect(pontoTemHorizonteAproveitavel(ponto)).toBe(true);
  });

  it("false sem camadas ou nenhuma aproveitável", () => {
    expect(pontoTemHorizonteAproveitavel(makePonto())).toBe(false);
  });
});
