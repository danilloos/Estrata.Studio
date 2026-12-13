import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({ listFichas: vi.fn(), getLimite: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("../detalhe/queries", () => ({ listFichasMediaDoLote: (...a: unknown[]) => m.listFichas(...a) }));
vi.mock("@/lib/limite_aceite/queries", () => ({ getLimiteEfetivo: (...a: unknown[]) => m.getLimite(...a) }));

import { calcularMediasLote } from "../detalhe/media";

const f = (i: number, desvio: number) => ({
  fichaId: `f${i}`, codigo: `C${i}`, dataColeta: `2026-11-0${i}`, status: "validado", desvio,
});

beforeEach(() => {
  m.listFichas.mockResolvedValue({
    teor: [1, 2, 3, 4].map((i) => f(i, 0.25)),
    espessura: [1, 2, 3, 4].map((i) => f(i, 4)),
    leituraFalhou: false,
  });
});

describe("calcularMediasLote — média nunca mais frouxa que a individual", () => {
  it("teor: individual 0,2 e média 0,3 → usa 0,2 (média 0,25 reprova)", async () => {
    m.getLimite.mockImplementation(async (_o: unknown, tipo: string) =>
      tipo === "tolerancia_teor_contrato"
        ? { tolerancia_pct: 0.2, tolerancia_media_pct: 0.3 }
        : { tol_percent: 5, tol_media_percent: 5, janela_m: 100 }
    );
    const r = await calcularMediasLote("obra", "lote");
    expect(r.medias.teor.status).toBe("reprovado");
  });

  it("espessura: individual 3 e média 5 → usa 3 (média 4 reprova)", async () => {
    m.getLimite.mockImplementation(async (_o: unknown, tipo: string) =>
      tipo === "tolerancia_teor_contrato"
        ? { tolerancia_pct: 0.3, tolerancia_media_pct: 0.3 }
        : { tol_percent: 3, tol_media_percent: 5, janela_m: 100 }
    );
    const r = await calcularMediasLote("obra", "lote");
    expect(r.medias.espessura.status).toBe("reprovado");
  });

  it("média mais apertada que a individual vale", async () => {
    m.getLimite.mockImplementation(async (_o: unknown, tipo: string) =>
      tipo === "tolerancia_teor_contrato"
        ? { tolerancia_pct: 0.3, tolerancia_media_pct: 0.2 }
        : { tol_percent: 5, tol_media_percent: 5, janela_m: 100 }
    );
    const r = await calcularMediasLote("obra", "lote");
    expect(r.medias.teor.status).toBe("reprovado");
  });

  it("repassa leituraFalhou", async () => {
    m.listFichas.mockResolvedValue({ teor: [], espessura: [], leituraFalhou: true });
    m.getLimite.mockResolvedValue({ tolerancia_pct: 0.3, tolerancia_media_pct: 0.3, tol_percent: 5, tol_media_percent: 5 });
    expect((await calcularMediasLote("obra", "lote")).leituraFalhou).toBe(true);
  });
});
