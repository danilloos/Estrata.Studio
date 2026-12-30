import { describe, it, expect } from "vitest";
import { TIPOS_OBRA } from "@/lib/domain/malha/tipos_obra";
import { ICONES, ICONE_CAMADAS, iconeDe } from "../icones";

describe("ícones (T-212)", () => {
  it("todo tipo do catálogo, toda camada e o genérico têm ícone", () => {
    for (const k of [...TIPOS_OBRA.map((t) => t.chave), ...ICONE_CAMADAS, "obra"]) {
      expect(ICONES[k]?.traco, k).toBeTruthy();
      expect(ICONES[k].cheio, k).toBeTruthy();
    }
    expect(Object.keys(ICONES)).toHaveLength(TIPOS_OBRA.length + ICONE_CAMADAS.length + 1);
  });
  it("traçados começam com M e ficam na grade 0..24", () => {
    for (const [k, i] of Object.entries(ICONES)) for (const d of [i.traco, i.cheio]) {
      expect(d, k).toMatch(/^M/i);
      for (const n of d.match(/-?\d+(\.\d+)?/g) ?? []) expect(Math.abs(Number(n)), `${k}: ${d}`).toBeLessThanOrEqual(24);
    }
  });
  it("iconeDe cai no genérico", () => {
    expect(iconeDe("oae")).toBe("oae");
    expect(iconeDe("cliente:Drenagem")).toBe("obra");
    expect(iconeDe(null)).toBe("obra");
  });
});
