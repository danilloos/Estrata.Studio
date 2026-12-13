import { describe, it, expect } from "vitest";
import { enderecoAuth, enderecoDataApi, origemAuth } from "../servicos";

// Único ponto que lê os endereços dos serviços de login e de dados.
// Regra de precedência: o nome antigo (NEON_*) vale primeiro. Motivo: a instalação hospedada só tem esses nomes e
// nunca muda de comportamento, mesmo que outra ferramenta defina um nome genérico (AUTH_*) no mesmo ambiente.

describe("enderecoAuth", () => {
  it("sem nenhuma variável: null", () => {
    expect(enderecoAuth({})).toBeNull();
  });
  it("só o nome antigo: usa-o (caminho hospedado, sem mudança)", () => {
    expect(enderecoAuth({ NEON_AUTH_BASE_URL: "https://auth.exemplo.test/auth" })).toBe("https://auth.exemplo.test/auth");
  });
  it("só o nome neutro: usa-o", () => {
    expect(enderecoAuth({ AUTH_BASE_URL: "http://auth:3000/auth" })).toBe("http://auth:3000/auth");
  });
  it("os dois: o nome antigo vence", () => {
    expect(enderecoAuth({ NEON_AUTH_BASE_URL: "https://velho/auth", AUTH_BASE_URL: "http://novo/auth" })).toBe("https://velho/auth");
  });
  it("nome antigo vazio cai no neutro", () => {
    expect(enderecoAuth({ NEON_AUTH_BASE_URL: "", AUTH_BASE_URL: "http://novo/auth" })).toBe("http://novo/auth");
  });
  it("tira barras finais", () => {
    expect(enderecoAuth({ AUTH_BASE_URL: "http://auth:3000/auth//" })).toBe("http://auth:3000/auth");
  });
});

describe("enderecoDataApi", () => {
  it("sem nenhuma variável: null", () => {
    expect(enderecoDataApi({})).toBeNull();
  });
  it("nome antigo, neutro e precedência", () => {
    expect(enderecoDataApi({ NEON_DATA_API_URL: "https://dev.example/rest/" })).toBe("https://dev.example/rest");
    expect(enderecoDataApi({ DATA_API_URL: "http://rest:3000" })).toBe("http://rest:3000");
    expect(enderecoDataApi({ NEON_DATA_API_URL: "https://velho", DATA_API_URL: "http://novo" })).toBe("https://velho");
  });
});

describe("origemAuth", () => {
  it("sem nenhuma variável: undefined (quem chama cai em APP_URL)", () => {
    expect(origemAuth({})).toBeUndefined();
  });
  it("nome antigo, neutro e precedência; sem barra final", () => {
    expect(origemAuth({ NEON_AUTH_ORIGIN: "http://localhost:3000/" })).toBe("http://localhost:3000");
    expect(origemAuth({ AUTH_ORIGIN: "https://app.exemplo.com.br" })).toBe("https://app.exemplo.com.br");
    expect(origemAuth({ NEON_AUTH_ORIGIN: "https://velho", AUTH_ORIGIN: "https://novo" })).toBe("https://velho");
  });
});
