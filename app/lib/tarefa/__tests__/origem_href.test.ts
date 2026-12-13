/**
 * T-214 A-01 — `origem_href` só aceita caminho interno do app. Sem isso, um
 * link `?origem_href=javascript:...` ou `//evil.com` virava o "Ver origem".
 */
import { describe, it, expect } from "vitest";
import { caminhoInternoOuNull } from "../schema";

describe("caminhoInternoOuNull", () => {
  it.each([
    ["/lotes/lote-42", "/lotes/lote-42"],
    ["/aplicacoes?x=1#a", "/aplicacoes?x=1#a"],
    ["/", "/"],
  ])("aceita %s", (entrada, esperado) => {
    expect(caminhoInternoOuNull(entrada)).toBe(esperado);
  });

  it.each([
    "//evil.com/x",
    "https://evil.com",
    "http://evil.com",
    "javascript:alert(1)",
    "data:text/html,x",
    "/\\evil.com",
    "\\evil.com",
    "/ok\\../x",
    "lotes/1",
    " /lotes/1",
    "/lotes/1\n",
    "",
  ])("rejeita %j", (entrada) => {
    expect(caminhoInternoOuNull(entrada)).toBeNull();
  });

  it("rejeita não-string", () => {
    expect(caminhoInternoOuNull(undefined)).toBeNull();
    expect(caminhoInternoOuNull(null)).toBeNull();
    expect(caminhoInternoOuNull(42)).toBeNull();
  });
});
