import { describe, it, expect } from "vitest";
import { isOneOf } from "../lista";

const CORES = ["azul", "verde"] as const;
type Cor = (typeof CORES)[number];

describe("lib/domain/lista — isOneOf (T-217 achado 11)", () => {
  it("aceita valor presente na lista", () => {
    expect(isOneOf(CORES, "azul")).toBe(true);
    expect(isOneOf(CORES, "verde")).toBe(true);
  });

  it("recusa valor ausente, vazio e de caixa diferente", () => {
    expect(isOneOf(CORES, "rosa")).toBe(false);
    expect(isOneOf(CORES, "")).toBe(false);
    expect(isOneOf(CORES, "Azul")).toBe(false);
  });

  it("recusa prototype keys (não usa `in`)", () => {
    expect(isOneOf(CORES, "length")).toBe(false);
    expect(isOneOf(CORES, "constructor")).toBe(false);
  });

  it("estreita o tipo para o union da lista", () => {
    const v: string = "azul";
    if (isOneOf(CORES, v)) {
      const cor: Cor = v;
      expect(cor).toBe("azul");
    } else {
      throw new Error("deveria estreitar");
    }
  });

  it("lista vazia recusa tudo", () => {
    expect(isOneOf([] as readonly string[], "x")).toBe(false);
  });
});
