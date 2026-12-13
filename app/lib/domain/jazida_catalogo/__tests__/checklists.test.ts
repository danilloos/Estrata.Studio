import { describe, it, expect } from "vitest";
import {
  CHECKLIST_ETAPA_1,
  CHECKLIST_ETAPA_2,
  CHECKLIST_ETAPA_3,
  CHECKLIST_ETAPA_4,
  CHECKLISTS,
  getChecklistEtapa,
} from "../checklists";
import { isItemKey } from "../matriz";

/**
 * T-119 — checklists documentais verbatim IN §5 (E1–E4).
 * Espelha SPECS-Pavicycle.studio.md §Jazidas §6.
 */

describe("T-119 — jazida_catalogo/checklists", () => {
  it("tem as contagens da IN §5: 11 · 17 · 14 · 6", () => {
    expect(CHECKLIST_ETAPA_1).toHaveLength(11);
    expect(CHECKLIST_ETAPA_2).toHaveLength(17);
    expect(CHECKLIST_ETAPA_3).toHaveLength(14);
    expect(CHECKLIST_ETAPA_4).toHaveLength(6);
  });

  it("CHECKLISTS indexa 1..4 com os mesmos arrays exportados", () => {
    expect(CHECKLISTS[1]).toBe(CHECKLIST_ETAPA_1);
    expect(CHECKLISTS[2]).toBe(CHECKLIST_ETAPA_2);
    expect(CHECKLISTS[3]).toBe(CHECKLIST_ETAPA_3);
    expect(CHECKLISTS[4]).toBe(CHECKLIST_ETAPA_4);
    expect(getChecklistEtapa(3)).toBe(CHECKLIST_ETAPA_3);
  });

  it("todo itemKey vinculado existe na matriz (isItemKey)", () => {
    const todas = [CHECKLIST_ETAPA_1, CHECKLIST_ETAPA_2, CHECKLIST_ETAPA_3, CHECKLIST_ETAPA_4].flat();
    const vinculadas = todas.filter((row) => row.itemKeys !== undefined);
    expect(vinculadas.length).toBeGreaterThan(0);
    for (const row of vinculadas) {
      for (const key of row.itemKeys ?? []) {
        expect(isItemKey(key), `chave órfã no checklist: ${key}`).toBe(true);
      }
    }
  });

  it("marca exatamente 3 requisitos condicionais", () => {
    const todas = Object.values(CHECKLISTS).flat();
    expect(todas.filter((row) => row.condicional === true)).toHaveLength(3);
  });

  it("preserva o texto verbatim da IN — spot checks", () => {
    expect(CHECKLIST_ETAPA_1[0]?.requisito).toBe("Ficha de inspeção de campo");
    expect(CHECKLIST_ETAPA_2.map((r) => r.requisito)).toContain("Proctor Intermediário e Modificado");
    expect(CHECKLIST_ETAPA_2.map((r) => r.requisito)).toContain("Anexo 2A ou 2B preenchido");
    expect(CHECKLIST_ETAPA_3.map((r) => r.requisito)).toContain("Classificação HRB");
    expect(CHECKLIST_ETAPA_4[0]?.requisito).toBe("Amostras guardadas por 1 ano");
  });
});
