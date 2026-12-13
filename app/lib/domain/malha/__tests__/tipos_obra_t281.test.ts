import { describe, expect, it } from "vitest";
import { CHAVES_AMPLIACAO, TIPO_ACESSOS, TIPOS_OBRA } from "@/lib/domain/malha/tipos_obra";

describe("T-281 chaves derivadas do catálogo", () => {
  it("TIPO_ACESSOS é uma chave do catálogo", () => {
    expect(TIPO_ACESSOS).toBe("acessos");
    expect(TIPOS_OBRA.some((t) => t.chave === TIPO_ACESSOS)).toBe(true);
  });

  it("CHAVES_AMPLIACAO = família ampliação de capacidade (5 tipos), derivada do catálogo", () => {
    expect([...CHAVES_AMPLIACAO].sort()).toEqual(
      ["acostamento", "contorno", "duplicacao", "faixa_adicional", "vias_marginais"],
    );
    expect([...CHAVES_AMPLIACAO].sort()).toEqual(
      TIPOS_OBRA.filter((t) => t.familia === "ampliacao_capacidade").map((t) => t.chave).sort(),
    );
  });
});
