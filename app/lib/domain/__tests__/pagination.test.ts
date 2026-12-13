import { describe, it, expect } from "vitest";
import { LISTAGEM_PAGE_SIZE, parsePageParam, rangeForPage } from "../pagination";

describe("parsePageParam — chave customizada (T-49)", () => {
  // A /ensaios tem 2 listagens paginadas independentes. Elas não colidem no
  // client (Radix só monta a aba ativa), mas o Server Component carrega as
  // duas no MESMO Promise.all — com um param único, avançar a página de uma
  // avançaria a query da outra junto, em silêncio.
  it("lê a chave pedida em vez de `page`", () => {
    expect(parsePageParam({ page: "2", pageCampo: "5" }, "pageCampo")).toBe(5);
  });

  it("as duas listagens da mesma URL não se contaminam", () => {
    const sp = { page: "2", pageCampo: "5" };

    expect(parsePageParam(sp)).toBe(2);
    expect(parsePageParam(sp, "pageCampo")).toBe(5);
  });

  it("chave ausente cai no default 1, sem herdar `page`", () => {
    expect(parsePageParam({ page: "7" }, "pageCampo")).toBe(1);
  });

  it("mantém as guardas da chave padrão (inválido → 1)", () => {
    expect(parsePageParam({ pageCampo: "-3" }, "pageCampo")).toBe(1);
    expect(parsePageParam({ pageCampo: "abc" }, "pageCampo")).toBe(1);
  });
});

describe("parsePageParam", () => {
  it("default 1 quando ausente", () => {
    expect(parsePageParam({})).toBe(1);
  });

  it("parseia string numérica", () => {
    expect(parsePageParam({ page: "3" })).toBe(3);
  });

  it("usa o 1º valor quando array (searchParams repetido)", () => {
    expect(parsePageParam({ page: ["2", "5"] })).toBe(2);
  });

  it("valor inválido (não numérico) cai para 1", () => {
    expect(parsePageParam({ page: "abc" })).toBe(1);
  });

  it("valor <= 0 cai para 1", () => {
    expect(parsePageParam({ page: "0" })).toBe(1);
    expect(parsePageParam({ page: "-5" })).toBe(1);
  });
});

describe("rangeForPage", () => {
  it("page 1 começa em 0", () => {
    expect(rangeForPage(1, 50)).toEqual({ from: 0, to: 49 });
  });

  it("page 2 começa em pageSize", () => {
    expect(rangeForPage(2, 50)).toEqual({ from: 50, to: 99 });
  });

  it("usa LISTAGEM_PAGE_SIZE como default", () => {
    expect(rangeForPage(1)).toEqual({ from: 0, to: LISTAGEM_PAGE_SIZE - 1 });
  });
});
