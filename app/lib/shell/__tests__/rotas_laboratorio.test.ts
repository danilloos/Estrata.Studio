import { describe, it, expect } from "vitest";
import { rotaPermitidaAoLaboratorio, rotaDeFichas } from "../rotas_laboratorio";

// 0227 (M3): o laboratório fica nas telas de ficha (e no perfil); as outras telas de `(operacao)` voltam para /fichas.
describe("rotaPermitidaAoLaboratorio", () => {
  it.each(["/fichas", "/fichas/", "/fichas/nova", "/fichas/abc-123", "/fichas/abc-123/grade", "/perfil", "/perfil/senha"])(
    "libera %s",
    (rota) => {
      expect(rotaPermitidaAoLaboratorio(rota)).toBe(true);
    }
  );

  it.each([
    "/home",
    "/obras",
    "/mapas",
    "/lotes",
    "/lotes/abc",
    "/nc",
    "/sondagens",
    "/qualidade",
    "/estudos/dosagem",
    "/ensaios",
    "/equipamentos",
    "/producao",
    "/minhas-tarefas",
    "/campo",
    "/fichasx",
    "/fichas-antigas",
    "/perfilx",
    "/",
    "",
  ])("fecha %s", (rota) => {
    expect(rotaPermitidaAoLaboratorio(rota)).toBe(false);
  });
});

describe("rotaDeFichas (só dentro de /fichas o laboratório escreve)", () => {
  it("é verdadeira em /fichas e nas filhas, falsa no perfil e fora", () => {
    expect(rotaDeFichas("/fichas")).toBe(true);
    expect(rotaDeFichas("/fichas/abc")).toBe(true);
    expect(rotaDeFichas("/perfil")).toBe(false);
    expect(rotaDeFichas("/fichasx")).toBe(false);
    expect(rotaDeFichas("/home")).toBe(false);
  });
});
