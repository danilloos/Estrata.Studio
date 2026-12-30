import { describe, it, expect } from "vitest";
import { FICHA_CATALOG } from "@/lib/domain/ficha_catalogo";
import { FICHA_FAMILIAS } from "@/lib/ficha/schema";
import {
  CATEGORIAS,
  CATEGORIA_LABEL,
  SUBGRUPOS_ASFALTO,
  SUBGRUPO_LABEL,
  categoriaDaFamilia,
  categoriaDaUrl,
  parseCategoria,
  subgrupoDeAsfalto,
} from "../categorias";

describe("categorias das fichas", () => {
  it("três categorias, na ordem Asfalto, Concreto, Solos e Agregados", () => {
    expect(CATEGORIAS).toEqual(["asfalto", "concreto", "solos"]);
    expect(CATEGORIAS.map((c) => CATEGORIA_LABEL[c])).toEqual(["Asfalto", "Concreto", "Solos e Agregados"]);
  });

  it("três subgrupos de asfalto: Ligantes, Misturas e Pista", () => {
    expect(SUBGRUPOS_ASFALTO.map((s) => SUBGRUPO_LABEL[s])).toEqual(["Ligantes", "Misturas", "Pista"]);
  });

  it("cada família grava em uma categoria", () => {
    expect(categoriaDaFamilia("ligantes")).toBe("asfalto");
    expect(categoriaDaFamilia("misturas_asfalticas")).toBe("asfalto");
    expect(categoriaDaFamilia("concreto_portland")).toBe("concreto");
    expect(categoriaDaFamilia("solos_agregados")).toBe("solos");
    for (const f of FICHA_FAMILIAS) expect(CATEGORIAS).toContain(categoriaDaFamilia(f));
  });

  it("todo código do catálogo cai em exatamente uma categoria, e todo de asfalto em um subgrupo", () => {
    for (const [codigo, spec] of Object.entries(FICHA_CATALOG)) {
      const categoria = categoriaDaFamilia(spec.familia);
      expect(CATEGORIAS.filter((c) => c === categoria), codigo).toHaveLength(1);
      if (categoria === "asfalto") expect(SUBGRUPOS_ASFALTO, codigo).toContain(subgrupoDeAsfalto(spec.familia, codigo));
    }
  });

  it("subgrupos: ligantes, pista (FE21, FE22, FE24, FE33, FE38) e o resto de asfalto em misturas", () => {
    expect(subgrupoDeAsfalto("ligantes", "FE17")).toBe("ligantes");
    for (const fe of ["FE21", "FE22", "FE24", "FE33", "FE38"]) expect(subgrupoDeAsfalto("misturas_asfalticas", fe)).toBe("pista");
    for (const fe of ["FE18", "FE19", "FE20", "FE34"]) expect(subgrupoDeAsfalto("misturas_asfalticas", fe)).toBe("misturas");
  });

  it("a URL manda: ?categoria vale; inválida cai em Todas; ?familia antigo leva à categoria e ao subgrupo", () => {
    expect(categoriaDaUrl("concreto", null)).toEqual({ categoria: "concreto", subgrupo: null });
    expect(categoriaDaUrl("xyz", null)).toEqual({ categoria: null, subgrupo: null });
    expect(categoriaDaUrl(null, null)).toEqual({ categoria: null, subgrupo: null });
    expect(categoriaDaUrl(null, "ligantes")).toEqual({ categoria: "asfalto", subgrupo: "ligantes" });
    expect(categoriaDaUrl(null, "misturas_asfalticas")).toEqual({ categoria: "asfalto", subgrupo: null });
    expect(categoriaDaUrl(null, "solos_agregados")).toEqual({ categoria: "solos", subgrupo: null });
    expect(categoriaDaUrl("solos", "ligantes")).toEqual({ categoria: "solos", subgrupo: null });
  });

  it("parseCategoria aceita só os três valores", () => {
    expect(parseCategoria("concreto")).toBe("concreto");
    expect(parseCategoria("solos")).toBe("solos");
    expect(parseCategoria("xyz")).toBeNull();
    expect(parseCategoria(null)).toBeNull();
  });
});
