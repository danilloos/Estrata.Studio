import { describe, it, expect } from "vitest";
import { partirEmLotes } from "../lotes";

const LIM = { blocosMax: 64, bytesMax: 8 * 1024 * 1024 };

describe("partirEmLotes", () => {
  it("lista vazia dá nenhum lote", () => {
    expect(partirEmLotes([], LIM)).toEqual([]);
  });

  it("fecha o lote em 64 blocos", () => {
    const lotes = partirEmLotes(new Array(130).fill(1000), LIM);
    expect(lotes.map((l) => l.ate - l.de)).toEqual([64, 64, 2]);
    expect(lotes[1].de).toBe(64);
  });

  it("fecha o lote antes de passar de 8 MiB e aceita exatamente 8 MiB", () => {
    const tres = 3 * 1024 * 1024;
    expect(partirEmLotes([tres, tres, tres], LIM).map((l) => l.ate - l.de)).toEqual([2, 1]);
    const metade = 4 * 1024 * 1024;
    expect(partirEmLotes([metade, metade, 1], LIM).map((l) => l.ate - l.de)).toEqual([2, 1]);
  });

  it("os lotes cobrem todos os blocos, em ordem e sem buraco", () => {
    const tam = Array.from({ length: 500 }, (_, i) => 1 + ((i * 7919) % 400000));
    const lotes = partirEmLotes(tam, LIM);
    expect(lotes[0].de).toBe(0);
    for (let i = 1; i < lotes.length; i++) expect(lotes[i].de).toBe(lotes[i - 1].ate);
    expect(lotes[lotes.length - 1].ate).toBe(500);
    for (const l of lotes) {
      expect(l.ate - l.de).toBeLessThanOrEqual(64);
      expect(tam.slice(l.de, l.ate).reduce((s, x) => s + x, 0)).toBeLessThanOrEqual(LIM.bytesMax);
    }
  });

  it("bloco sozinho acima de 8 MiB é erro, não lote", () => {
    expect(() => partirEmLotes([LIM.bytesMax + 1], LIM)).toThrow(RangeError);
  });
});
