import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RASCUNHO_VERSAO,
  apagarRascunho,
  apagarRascunhosDoUsuario,
  chaveRascunho,
  gravarRascunho,
  lerRascunho,
  varrerRascunhosVencidos,
  type ContextoRascunho,
} from "../armazenamento";
import { createMemoryStore, limparAoExpirarSessao } from "@/lib/offline/db";
import { fimDaValidade } from "../validade";

const ANA: ContextoRascunho = { userId: "u-ana", clienteId: "c-1", obraId: "o-1" };
const BETO: ContextoRascunho = { userId: "u-beto", clienteId: "c-1", obraId: "o-1" };
const T0 = Date.UTC(2026, 11, 1, 12, 0, 0);

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("armazenamento do rascunho", () => {
  it("grava e lê o rascunho do mesmo usuário, cliente, obra, formulário e alvo", () => {
    expect(gravarRascunho(ANA, "nc", null, { titulo: "Placa quebrada" }, T0)).toBe(true);
    expect(lerRascunho(ANA, "nc", null, T0 + 1000)).toEqual({ salvoEm: T0, valores: { titulo: "Placa quebrada" } });
  });

  it("a chave amarra usuário, cliente, obra, formulário e alvo", () => {
    const base = chaveRascunho(ANA, "dosagem", "d-1");
    expect(base).toContain("u-ana");
    expect(base).toContain("c-1");
    expect(base).toContain("o-1");
    expect(base).toContain("dosagem");
    expect(base).toContain("d-1");
    expect(chaveRascunho(ANA, "dosagem", null)).not.toBe(base);
    expect(chaveRascunho({ ...ANA, obraId: "o-2" }, "dosagem", "d-1")).not.toBe(base);
    expect(chaveRascunho({ ...ANA, clienteId: "c-2" }, "dosagem", "d-1")).not.toBe(base);
    expect(chaveRascunho(BETO, "dosagem", "d-1")).not.toBe(base);
  });

  it("outro usuário no mesmo aparelho não lê o rascunho", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "da Ana" }, T0);
    expect(lerRascunho(BETO, "nc", null, T0)).toBeNull();
  });

  it("outra obra, outro cliente, outro formulário ou outro alvo não leem", () => {
    gravarRascunho(ANA, "dosagem", "d-1", { numero: "X" }, T0);
    expect(lerRascunho({ ...ANA, obraId: "o-2" }, "dosagem", "d-1", T0)).toBeNull();
    expect(lerRascunho({ ...ANA, clienteId: "c-2" }, "dosagem", "d-1", T0)).toBeNull();
    expect(lerRascunho(ANA, "nc", "d-1", T0)).toBeNull();
    expect(lerRascunho(ANA, "dosagem", "d-2", T0)).toBeNull();
    expect(lerRascunho(ANA, "dosagem", null, T0)).toBeNull();
  });

  // Regra nova (decisão do dono): vale até o fim do dia seguinte ao do último salvamento (validade.test.ts).
  it("vence no fim do dia seguinte ao último salvamento e a leitura apaga o vencido", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0);
    expect(lerRascunho(ANA, "nc", null, fimDaValidade(T0) - 1)).not.toBeNull();
    expect(lerRascunho(ANA, "nc", null, fimDaValidade(T0))).toBeNull();
    expect(window.localStorage.length).toBe(0);
  });

  it("salvar de novo renova a validade (conta do último salvamento)", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0);
    gravarRascunho(ANA, "nc", null, { titulo: "ab" }, T0 + 20 * 3600_000);
    expect(lerRascunho(ANA, "nc", null, fimDaValidade(T0) + 3600_000)?.valores).toEqual({ titulo: "ab" });
  });

  it("a varredura apaga os vencidos de QUALQUER usuário e mantém os válidos", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "velho" }, T0);
    gravarRascunho(BETO, "nc", null, { titulo: "novo" }, T0 + 20 * 3600_000);
    const depois = fimDaValidade(T0) + 1000;
    const apagados = varrerRascunhosVencidos(depois);
    expect(apagados).toBe(1);
    expect(lerRascunho(ANA, "nc", null, depois)).toBeNull();
    expect(lerRascunho(BETO, "nc", null, depois)?.valores).toEqual({ titulo: "novo" });
  });

  it("a varredura apaga rascunho de formato antigo ou corrompido e não toca outras chaves", () => {
    window.localStorage.setItem("estrata.rascunho.antigo", JSON.stringify({ v: RASCUNHO_VERSAO + 1, salvoEm: T0, valores: {} }));
    window.localStorage.setItem("estrata.rascunho.lixo", "{não é json");
    window.localStorage.setItem("pavicycle.clock.offset", "10|20");
    varrerRascunhosVencidos(T0);
    expect(window.localStorage.getItem("estrata.rascunho.antigo")).toBeNull();
    expect(window.localStorage.getItem("estrata.rascunho.lixo")).toBeNull();
    expect(window.localStorage.getItem("pavicycle.clock.offset")).toBe("10|20");
  });

  it("descarta rascunho de outra versão do formato na leitura", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0);
    const chave = chaveRascunho(ANA, "nc", null);
    window.localStorage.setItem(chave, JSON.stringify({ v: RASCUNHO_VERSAO + 1, salvoEm: T0, valores: { titulo: "a" } }));
    expect(lerRascunho(ANA, "nc", null, T0)).toBeNull();
    expect(window.localStorage.getItem(chave)).toBeNull();
  });

  it("apagarRascunho remove só aquele", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0);
    gravarRascunho(ANA, "dosagem", null, { numero: "b" }, T0);
    apagarRascunho(ANA, "nc", null);
    expect(lerRascunho(ANA, "nc", null, T0)).toBeNull();
    expect(lerRascunho(ANA, "dosagem", null, T0)).not.toBeNull();
  });

  it("'Sair' apaga todos os rascunhos do usuário e só dele", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0);
    gravarRascunho({ ...ANA, obraId: "o-2" }, "dosagem", "d-1", { numero: "b" }, T0);
    gravarRascunho(BETO, "nc", null, { titulo: "do Beto" }, T0);
    window.localStorage.setItem("pavicycle.clock.offset", "10|20");
    apagarRascunhosDoUsuario("u-ana");
    expect(lerRascunho(ANA, "nc", null, T0)).toBeNull();
    expect(lerRascunho({ ...ANA, obraId: "o-2" }, "dosagem", "d-1", T0)).toBeNull();
    expect(lerRascunho(BETO, "nc", null, T0)).not.toBeNull();
    expect(window.localStorage.getItem("pavicycle.clock.offset")).toBe("10|20");
  });

  it("'Sair' sem usuário conhecido (null ou vazio) não apaga nada: uma pessoa não apaga o rascunho de outra", () => {
    gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0);
    gravarRascunho(BETO, "nc", null, { titulo: "b" }, T0);
    apagarRascunhosDoUsuario(null);
    apagarRascunhosDoUsuario("");
    expect(lerRascunho(ANA, "nc", null, T0)).not.toBeNull();
    expect(lerRascunho(BETO, "nc", null, T0)).not.toBeNull();
  });

  it("o id de um usuário não apaga o de outro cujo id começa igual", () => {
    const ANA2: ContextoRascunho = { userId: "u-ana-2", clienteId: "c-1", obraId: "o-1" };
    gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0);
    gravarRascunho(ANA2, "nc", null, { titulo: "a2" }, T0);
    apagarRascunhosDoUsuario("u-ana");
    expect(lerRascunho(ANA, "nc", null, T0)).toBeNull();
    expect(lerRascunho(ANA2, "nc", null, T0)).not.toBeNull();
  });

  it("a saída por inatividade NÃO apaga o rascunho", async () => {
    gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0);
    await limparAoExpirarSessao(createMemoryStore());
    expect(lerRascunho(ANA, "nc", null, T0)).not.toBeNull();
  });

  it("armazenamento indisponível não lança", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("cota", "QuotaExceededError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("bloqueado", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new DOMException("bloqueado", "SecurityError");
    });
    expect(gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0)).toBe(false);
    expect(lerRascunho(ANA, "nc", null, T0)).toBeNull();
    expect(() => apagarRascunho(ANA, "nc", null)).not.toThrow();
    expect(() => varrerRascunhosVencidos(T0)).not.toThrow();
    expect(() => apagarRascunhosDoUsuario("u-ana")).not.toThrow();
  });

  it("sem localStorage (acesso lança ao ler a propriedade) também não lança", () => {
    const orig = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("bloqueado", "SecurityError");
      },
    });
    try {
      expect(gravarRascunho(ANA, "nc", null, { titulo: "a" }, T0)).toBe(false);
      expect(lerRascunho(ANA, "nc", null, T0)).toBeNull();
      expect(() => varrerRascunhosVencidos(T0)).not.toThrow();
    } finally {
      Object.defineProperty(window, "localStorage", orig);
    }
  });
});
