/**
 * Citações normativas das etapas macro (T-182): `norma` de cada ensaio
 * obrigatório cita a norma vigente com ano/edição.
 */

import { describe, it, expect } from "vitest";
import { FASES_CATALOGO } from "../etapas_macro";

const normas = FASES_CATALOGO.flatMap((f) => f.ensaios.map((e) => e.norma));

function normaDe(fase: string, tipo: string): string {
  const spec = FASES_CATALOGO.find(
    (f) => f.fase === fase && f.ensaios.some((e) => e.tipo === tipo)
  );
  return spec!.ensaios.find((e) => e.tipo === tipo)!.norma;
}

describe("etapas_macro — normas vigentes com edição", () => {
  it("nenhuma citação desatualizada ou sem ano", () => {
    expect(normas.length).toBeGreaterThan(0);
    for (const norma of normas) {
      expect(norma).not.toMatch(/DNER-ME 026\/94/);
      expect(norma).not.toMatch(/\bASTM D2041\b(?<!equivalente ASTM D2041)/);
      expect(norma).not.toMatch(/\bAASHTO T283\b(?<!equivalente AASHTO T283)/);
      expect(norma).not.toMatch(/PAV\/01/);
      expect(norma).not.toMatch(/DNER-ME 080\/94/); // cancelada -> DNIT 459/2025-ME
      expect(norma).not.toMatch(/DNER-ME 092\/94/); // substituída -> DNIT 458/2025-ME
      expect(norma).not.toMatch(/DNIT \d{3}-(ME|ES|EM)\b/); // sem ano
      expect(norma).not.toMatch(/NBR \d+(?!:\d{4})(?=\s|$)/); // NBR sem edição
    }
  });

  it("fixa as substituições da fatia anterior (equivalente ASTM/AASHTO)", () => {
    expect(normaDe("dosagem", "rice")).toBe(
      "DNIT 427/2020-ME (equivalente ASTM D2041)"
    );
    expect(normaDe("dosagem", "dui")).toBe(
      "DNIT 180/2018-ME (equivalente AASHTO T283)"
    );
  });

  it("fixa as citações atualizadas desta fatia", () => {
    expect(normaDe("dosagem", "caracterizacao_cap_50_70")).toBe(
      "DNIT 155/2010-ME (penetração) · DNIT 131/2010-ME (ponto de amolecimento); " +
        "espec. DNIT 095/2006-EM"
    );
    expect(normaDe("dosagem", "marshall_estabilidade")).toBe(
      "DNIT 447/2024-ME (Marshall)"
    );
    expect(normaDe("usinagem", "teor_de_ligante")).toBe(
      "DNER-ME 053/94 / DNIT 158/2011-ME + ASTM D6307"
    );
    expect(normaDe("usinagem", "granulometria")).toBe("DNIT 412/2025-ME");
    expect(normaDe("aplicacao", "resistencia_compressao_base")).toBe(
      "ABNT NBR 5739:2018"
    );
    const normasDe = (tipo: string) =>
      FASES_CATALOGO.flatMap((f) => f.ensaios.filter((e) => e.tipo === tipo)).map(
        (e) => e.norma
      );
    expect(normasDe("caracterizacao_solo")).toEqual([
      "DNIT 459/2025-ME (granulometria) · DNER-ME 122/94 (LL) · DNER-ME 082/94 (LP)",
      "DNIT 459/2025-ME",
    ]);
    expect(normasDe("grau_compactacao_subleito")).toEqual([
      "DNIT 458/2025-ME (densidade in situ, frasco de areia)",
      "DNIT 458/2025-ME (densidade in situ, frasco de areia)",
    ]);
    const gc = FASES_CATALOGO.filter((f) => f.fase === "aplicacao").flatMap((f) =>
      f.ensaios.filter((e) => e.tipo === "grau_compactacao").map((e) => e.norma)
    );
    expect(gc).toHaveLength(2);
    for (const norma of gc) expect(norma).toMatch(/^DNIT 031\/2024-ES \(controle de execução/);
  });
});
