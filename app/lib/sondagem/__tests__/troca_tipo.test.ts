import { describe, it, expect } from "vitest";
import { filhasQueSomem, mensagemTrocaDeTipo } from "../troca_tipo";

describe("troca de tipo × filhas", () => {
  it("quais listas somem em cada tipo", () => {
    expect(filhasQueSomem("trado")).toEqual(["spt", "manobras", "dcp"]);
    expect(filhasQueSomem("pavimento")).toEqual(["spt", "na", "manobras", "dcp"]);
    expect(filhasQueSomem("spt")).toEqual(["manobras", "dcp"]);
    expect(filhasQueSomem("mista")).toEqual(["dcp"]);
    expect(filhasQueSomem("dcp")).toEqual(["spt", "na", "manobras"]);
  });

  it("mensagem nomeia o que apagar e o tipo de destino", () => {
    expect(mensagemTrocaDeTipo("trado", { spt: 12 })).toBe(
      "Este furo tem 12 cravações SPT gravadas. Apague-as antes de mudar o tipo para Trado."
    );
    expect(mensagemTrocaDeTipo("pavimento", { spt: 1, na: 2 })).toBe(
      "Este furo tem 1 cravação SPT gravada e 2 leituras de nível d'água gravadas. Apague-as antes de mudar o tipo para Sondagem de pavimento."
    );
    expect(mensagemTrocaDeTipo("spt", { manobras: 1 })).toContain("Apague-a antes");
  });

  it("sem linhas nas listas que somem, ou só em listas que ficam → null", () => {
    expect(mensagemTrocaDeTipo("trado", { spt: 0, na: 3 })).toBeNull();
    expect(mensagemTrocaDeTipo("mista", { spt: 5, manobras: 5, na: 5 })).toBeNull();
  });
});
