import { describe, expect, it } from "vitest";
import {
  criterioMediaLote,
  MEDIA_LOTE_MAX_FICHAS,
  MEDIA_LOTE_MIN_FICHAS,
  type FichaMediaLote,
} from "./media_lote";

function ficha(i: number, desvio: number | null, extra: Partial<FichaMediaLote> = {}): FichaMediaLote {
  return {
    fichaId: `f${i}`,
    codigo: `FE20-${i}`,
    dataColeta: `2026-11-${String(i).padStart(2, "0")}`,
    status: "validado",
    desvio,
    ...extra,
  };
}

const base = { tolerancia: 0.2, unidade: "p.p." as const, norma: "política do cliente, asfalto 06" };

describe("criterioMediaLote (DECISÃO-64)", () => {
  it("3 fichas: não avaliado (neutro)", () => {
    const r = criterioMediaLote({ ...base, fichas: [ficha(1, 0.1), ficha(2, 0.1), ficha(3, 0.1)] });
    expect(r.status).toBe("nao_avaliado");
    expect(r.n).toBe(3);
    expect(r.detalhe).toContain(`3 de ${MEDIA_LOTE_MIN_FICHAS}`);
    expect(r.detalhe).toContain("média não avaliada");
  });

  it("4 fichas dentro da tolerância: aprovado", () => {
    const r = criterioMediaLote({ ...base, fichas: [1, 2, 3, 4].map((i) => ficha(i, 0.1)) });
    expect(r.status).toBe("aprovado");
    expect(r.media).toBeCloseTo(0.1);
    expect(r.fichasUsadas).toHaveLength(4);
  });

  it("4 fichas fora da tolerância: reprovado", () => {
    const r = criterioMediaLote({ ...base, fichas: [1, 2, 3, 4].map((i) => ficha(i, 0.3)) });
    expect(r.status).toBe("reprovado");
  });

  it("desvios com sinais opostos se compensam na média", () => {
    const r = criterioMediaLote({ ...base, fichas: [ficha(1, 0.4), ficha(2, -0.4), ficha(3, 0.1), ficha(4, -0.1)] });
    expect(r.status).toBe("aprovado");
    expect(r.media).toBeCloseTo(0);
  });

  it("limite exato é aprovado (≤)", () => {
    const r = criterioMediaLote({ ...base, tolerancia: 0.5, fichas: [1, 2, 3, 4].map((i) => ficha(i, 0.5)) });
    expect(r.status).toBe("aprovado");
  });

  it("12 fichas: usa só as 10 mais recentes por data de coleta", () => {
    const fichas = Array.from({ length: 12 }, (_, k) => ficha(k + 1, k < 2 ? 5 : 0.1));
    const r = criterioMediaLote({ ...base, fichas });
    expect(r.n).toBe(MEDIA_LOTE_MAX_FICHAS);
    expect(r.fichasUsadas.map((f) => f.fichaId)).not.toContain("f1");
    expect(r.fichasUsadas.map((f) => f.fichaId)).not.toContain("f2");
    expect(r.status).toBe("aprovado");
  });

  it("mesma data de coleta: desempate estável por fichaId, independente da ordem de entrada", () => {
    const mesmaData = Array.from({ length: 12 }, (_, k) => ficha(1, k < 2 ? 5 : 0.1, { fichaId: `f${String(k).padStart(2, "0")}`, dataColeta: "2026-11-10" }));
    const a = criterioMediaLote({ ...base, fichas: mesmaData });
    const b = criterioMediaLote({ ...base, fichas: [...mesmaData].reverse() });
    expect(a.fichasUsadas.map((f) => f.fichaId)).toEqual(b.fichasUsadas.map((f) => f.fichaId));
    expect(a.n).toBe(10);
  });

  it("ficha sem valor é ignorada", () => {
    const r = criterioMediaLote({ ...base, fichas: [ficha(1, 0.1), ficha(2, null), ficha(3, 0.1), ficha(4, 0.1)] });
    expect(r.n).toBe(3);
    expect(r.status).toBe("nao_avaliado");
  });

  it("status em_ensaio é ignorado; reprovada entra", () => {
    const r = criterioMediaLote({
      ...base,
      fichas: [
        ficha(1, 0.1),
        ficha(2, 0.1, { status: "em_ensaio" }),
        ficha(3, 0.1, { status: "reprovado" }),
        ficha(4, 0.1),
        ficha(5, 0.1),
      ],
    });
    expect(r.n).toBe(4);
    expect(r.fichasUsadas.map((f) => f.fichaId)).toContain("f3");
    expect(r.fichasUsadas.map((f) => f.fichaId)).not.toContain("f2");
  });

  it("traz fórmula para o CalcPopover", () => {
    const r = criterioMediaLote({ ...base, fichas: [1, 2, 3, 4].map((i) => ficha(i, 0.1)) });
    expect(r.calc.formula).toContain("0,2");
    expect(r.calc.vars.length).toBeGreaterThan(0);
    expect(r.calc.norm).toBe(base.norma);
  });
});
