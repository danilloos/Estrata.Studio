import { describe, it, expect } from "vitest";
import { ETAPAS, etapaAtual, type EstadoImplantacao } from "@/lib/domain/malha/etapa";

const completo: EstadoImplantacao = {
  concessaoId: "c1",
  marcos: 5018,
  coberturaPct: 100,
  obras: 12,
  obrasSemSegmento: 0,
};

describe("T-169 etapaAtual — retomada derivada do que existe (§9)", () => {
  it("ordem das etapas do stepper", () => {
    expect(ETAPAS.map((e) => e.chave)).toEqual([
      "concessao",
      "malha",
      "lotes",
      "obras",
      "segmentos",
      "revisao",
    ]);
  });

  it.each<[string, Partial<EstadoImplantacao>, string]>([
    ["sem concessão escolhida", { concessaoId: null }, "concessao"],
    ["malha vazia", { marcos: 0 }, "malha"],
    ["lotes não cobrem a malha toda", { coberturaPct: 87.5 }, "lotes"],
    ["nenhuma obra", { obras: 0 }, "obras"],
    ["obra sem segmento", { obrasSemSegmento: 2 }, "segmentos"],
    ["tudo configurado", {}, "revisao"],
  ])("%s → %s", (_, parcial, esperado) => {
    expect(etapaAtual({ ...completo, ...parcial })).toBe(esperado);
  });

  it("a primeira pendência vence: sem malha, não importa o resto", () => {
    expect(etapaAtual({ ...completo, marcos: 0, coberturaPct: 0, obras: 0 })).toBe("malha");
  });
});
