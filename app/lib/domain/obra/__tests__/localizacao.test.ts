import { describe, expect, it } from "vitest";
import {
  LOCALIZACOES_ACESSO, ROTULO_LOCALIZACAO, ROTULO_PROVISORIA, resumoLocalizacao, ehLocalizacaoAcesso,
} from "../localizacao";

describe("LOCALIZACOES_ACESSO", () => {
  it("lista e rótulos", () => {
    expect([...LOCALIZACOES_ACESSO]).toEqual(["provisoria", "confirmada"]);
    expect(ROTULO_LOCALIZACAO.provisoria).toBe("Localização provisória");
    expect(ROTULO_LOCALIZACAO.confirmada).toBe("Localização confirmada");
    expect(ROTULO_PROVISORIA).toBe("Localização provisória");
  });
  it("ehLocalizacaoAcesso", () => {
    expect(ehLocalizacaoAcesso("provisoria")).toBe(true);
    expect(ehLocalizacaoAcesso("confirmada")).toBe(true);
    expect(ehLocalizacaoAcesso("x")).toBe(false);
    expect(ehLocalizacaoAcesso(null)).toBe(false);
  });
});

describe("resumoLocalizacao(total, provisorios)", () => {
  it("textos exatos", () => {
    expect(resumoLocalizacao(3, 2)).toBe("3 acessos · 2 com localização provisória");
    expect(resumoLocalizacao(1, 1)).toBe("1 acesso · localização provisória");
    expect(resumoLocalizacao(3, 0)).toBe("3 acessos · localização confirmada");
    expect(resumoLocalizacao(1, 0)).toBe("1 acesso · localização confirmada");
    expect(resumoLocalizacao(4, 4)).toBe("4 acessos · localização provisória");
    expect(resumoLocalizacao(2, 1)).toBe("2 acessos · 1 com localização provisória");
  });
  it("sem acessos: vazio", () => {
    expect(resumoLocalizacao(0, 0)).toBe("");
  });
});
