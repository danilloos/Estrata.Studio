import { describe, expect, it } from "vitest";
import { partesDaChave, validarChave } from "../chave";
import { CNPJ_EMITENTE, dv43, montarChave } from "./exemplo";

describe("validarChave", () => {
  it("aceita chave de 44 dígitos com dígito verificador certo", () => {
    expect(validarChave(montarChave())).toBe(true);
    expect(validarChave(montarChave({ nnf: "99", serie: "12", cnf: "00000001" }))).toBe(true);
  });

  it("recusa dígito verificador errado", () => {
    const c = montarChave();
    const errado = c.slice(0, 43) + String((Number(c[43]) + 1) % 10);
    expect(validarChave(errado)).toBe(false);
  });

  it("recusa tamanho errado, letras e texto vazio", () => {
    const c = montarChave();
    expect(validarChave(c.slice(0, 43))).toBe(false);
    expect(validarChave(c + "0")).toBe(false);
    expect(validarChave(c.slice(0, 20) + "A" + c.slice(21))).toBe(false);
    expect(validarChave("")).toBe(false);
    expect(validarChave(" " + c)).toBe(false);
  });

  it("dígito verificador 0 vale quando o resto da divisão é 0 ou 1", () => {
    // Procura um prefixo cujo resto seja 0 ou 1 e confere que o dígito esperado é 0.
    let achou = false;
    for (let n = 1; n < 400 && !achou; n++) {
      const c43 = montarChave({ nnf: String(n) }).slice(0, 43);
      if (dv43(c43) === "0") {
        achou = true;
        expect(validarChave(c43 + "0")).toBe(true);
        expect(validarChave(c43 + "1")).toBe(false);
      }
    }
    expect(achou).toBe(true);
  });
});

describe("partesDaChave", () => {
  it("separa UF, ano e mês, CNPJ, modelo, série e número (sem zeros à esquerda na série e no número)", () => {
    const p = partesDaChave(montarChave({ serie: "1", nnf: "1234" }));
    expect(p).toEqual({ uf: "35", ano: "2026", mes: "12", cnpj: CNPJ_EMITENTE, modelo: "55", serie: "1", numero: "1234" });
  });

  it("devolve null quando não há 44 dígitos", () => {
    expect(partesDaChave("123")).toBeNull();
    expect(partesDaChave("")).toBeNull();
  });
});
