import { describe, it, expect } from "vitest";
import {
  fieldErrorsFirstOf,
  fieldErrorsFrom,
  fieldErrorsOf,
  mensagemDeCampo,
} from "../field-errors";

const issues = [
  { path: ["itens", 0, "massa"], message: "a" },
  { path: ["itens", 1, "massa"], message: "b" },
  { path: ["nome"], message: "c" },
  { path: ["nome"], message: "d" },
  { path: [], message: "raiz" },
];

describe("fieldErrorsFirstOf — campo raiz, primeiro erro vence", () => {
  it("usa path[0] e mantém a primeira mensagem", () => {
    expect(fieldErrorsFirstOf(issues)).toEqual({ itens: "a", nome: "c" });
  });
  it("ignora issue sem path", () => {
    expect(fieldErrorsFirstOf([{ path: [], message: "x" }])).toEqual({});
  });
  it("path[0] numérico vira chave texto", () => {
    expect(fieldErrorsFirstOf([{ path: [0], message: "x" }])).toEqual({ "0": "x" });
  });
});

describe("fieldErrorsFrom / fieldErrorsOf (já existentes — contrato)", () => {
  it("From: caminho completo, primeiro vence, ignora vazio", () => {
    expect(fieldErrorsFrom(issues)).toEqual({
      "itens.0.massa": "a",
      "itens.1.massa": "b",
      nome: "c",
    });
  });
  it("Of: path[0], último vence", () => {
    expect(fieldErrorsOf({ issues })).toEqual({ itens: "b", nome: "d" });
  });
});

describe("mensagemDeCampo — erro do cliente (RHF) antes do erro do servidor", () => {
  const erroServidor = { ok: false as const, fieldErrors: { nome: "servidor" } };
  it("prioriza a mensagem do RHF", () => {
    expect(mensagemDeCampo({ nome: { message: "cliente" } }, erroServidor, "nome")).toBe("cliente");
  });
  it("cai no fieldErrors da action quando não há erro do cliente", () => {
    expect(mensagemDeCampo({}, erroServidor, "nome")).toBe("servidor");
  });
  it("estado nulo, ok ou sem fieldErrors devolve undefined", () => {
    expect(mensagemDeCampo({}, null, "nome")).toBeUndefined();
    expect(mensagemDeCampo({}, { ok: true }, "nome")).toBeUndefined();
    expect(mensagemDeCampo({}, { ok: false }, "nome")).toBeUndefined();
  });
  it("mensagem do cliente não-string é ignorada", () => {
    expect(mensagemDeCampo({ nome: { message: 3 } }, erroServidor, "nome")).toBe("servidor");
  });
});
