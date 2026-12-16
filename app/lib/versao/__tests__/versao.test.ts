import { describe, it, expect } from "vitest";
import { haVersaoNova, ehAcaoNaoEncontrada } from "../versao";

describe("haVersaoNova: compara o número de build desta tela com o do servidor", () => {
  it("igual: não há versão nova", () => {
    expect(haVersaoNova("20261216.1030", "20261216.1030")).toBe(false);
  });
  it("diferente: há versão nova", () => {
    expect(haVersaoNova("20261216.1030", "20261216.1140")).toBe(true);
  });
  it("desenvolvimento local (dev): nunca avisa", () => {
    expect(haVersaoNova("dev", "20261216.1140")).toBe(false);
    expect(haVersaoNova("dev", "dev")).toBe(false);
  });
  it("resposta vazia, inválida ou ausente: não avisa (sem sinal não vira aviso falso)", () => {
    expect(haVersaoNova("20261216.1030", "")).toBe(false);
    expect(haVersaoNova("20261216.1030", null)).toBe(false);
    expect(haVersaoNova("20261216.1030", undefined)).toBe(false);
    expect(haVersaoNova("20261216.1030", 5)).toBe(false);
  });
});

describe("ehAcaoNaoEncontrada: o servidor novo não conhece a ação chamada pela tela antiga", () => {
  it("resposta com o cabeçalho do Next, qualquer que seja o status (o Next 16.5 devolve 409; medido contra servidor de verdade)", () => {
    const h = { "x-nextjs-action-not-found": "1" };
    expect(ehAcaoNaoEncontrada(new Response("x", { status: 409, headers: h }))).toBe(true);
    expect(ehAcaoNaoEncontrada(new Response("x", { status: 404, headers: h }))).toBe(true);
  });
  it("409 sem o cabeçalho (conflito comum) não conta", () => {
    expect(ehAcaoNaoEncontrada(new Response("x", { status: 409 }))).toBe(false);
  });
  it("404 comum, sem o cabeçalho, não conta", () => {
    expect(ehAcaoNaoEncontrada(new Response("x", { status: 404 }))).toBe(false);
  });
  it("200 não conta", () => {
    expect(ehAcaoNaoEncontrada(new Response("x", { status: 200 }))).toBe(false);
  });
});
