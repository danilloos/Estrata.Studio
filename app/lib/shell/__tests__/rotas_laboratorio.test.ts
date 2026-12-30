import { describe, it, expect } from "vitest";
import { rotaPermitidaAoLaboratorio, rotaDeFichas } from "../rotas_laboratorio";

// 0227 (M3): o laboratório fica nas telas de ficha (e no perfil); as outras telas de `(operacao)` voltam para /fichas.
describe("rotaPermitidaAoLaboratorio", () => {
  it.each([
    "/fichas",
    "/fichas/",
    "/fichas/nova",
    "/fichas/abc-123",
    "/fichas/abc-123/grade",
    "/perfil",
    "/perfil/senha",
    // Concreto moldado: o laboratório lê a lista e a moldagem (liga e solta cilindro pela própria tela), nada além.
    "/concreto",
    "/concreto/",
    "/concreto/abc-123",
    // Recebimento de testemunhos (0245): a lista dos envios e a conferência.
    "/recebimento",
    "/recebimento/abc-123",
  ])(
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
    "/concretox",
    "/concreto/abc/outra-tela",
    "/etiquetas/concreto",
    "/fichas-antigas",
    "/perfilx",
    "/recebimentos",
    "/sondagens/testemunho/envios",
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
    expect(rotaDeFichas("/recebimento")).toBe(false);
  });

  it("o concreto moldado não é tela de ficha: lá o laboratório não ganha o botão de cadastrar moldagem", () => {
    expect(rotaDeFichas("/concreto")).toBe(false);
    expect(rotaDeFichas("/concreto/abc")).toBe(false);
  });
});
