import { describe, it, expect, vi, beforeEach } from "vitest";

// Selo do menu lateral: cadastros manuais de aplicação pendentes da obra aberta, só para quem decide (0204).
const h = vi.hoisted(() => ({ pode: vi.fn(), contar: vi.fn(), from: vi.fn() }));

vi.mock("@/lib/auth", () => ({ podeGerirAplicacao: (...a: unknown[]) => h.pode(...a) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from(tabela: string) {
      h.from(tabela);
      const b: Record<string, unknown> = {};
      b.select = (...args: unknown[]) => {
        h.from("select", ...args);
        return b;
      };
      b.eq = (...args: unknown[]) => {
        h.from("eq", ...args);
        return b;
      };
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(h.contar()).then(res, rej);
      return b;
    },
  }),
}));

import { contarPendentesDoMenu } from "../pendentes_menu";
import { seloPendentes } from "../status";

beforeEach(() => {
  h.pode.mockReset().mockResolvedValue(true);
  h.contar.mockReset().mockResolvedValue({ count: 3, error: null });
  h.from.mockReset();
});

describe("seloPendentes (apresentação)", () => {
  it("0 pendentes: sem selo", () => {
    expect(seloPendentes(0)).toBeNull();
  });
  it("3 pendentes: texto 3 e nome lido pelo leitor de tela", () => {
    expect(seloPendentes(3)).toEqual({ texto: "3", nome: "3 aplicações pendentes de decisão" });
  });
  it("1 pendente: singular", () => {
    expect(seloPendentes(1)).toEqual({ texto: "1", nome: "1 aplicação pendente de decisão" });
  });
  it("99 mostra 99 e 120 mostra 99+, com o número exato no nome", () => {
    expect(seloPendentes(99)?.texto).toBe("99");
    expect(seloPendentes(120)).toEqual({ texto: "99+", nome: "120 aplicações pendentes de decisão" });
  });
});

describe("contarPendentesDoMenu", () => {
  it("quem pode decidir: conta só as pendentes da obra aberta", async () => {
    await expect(contarPendentesDoMenu("obra-1")).resolves.toBe(3);
    expect(h.pode).toHaveBeenCalledWith("obra-1");
    expect(h.from).toHaveBeenCalledWith("aplicacao_pendente");
    expect(h.from).toHaveBeenCalledWith("eq", "obra_id", "obra-1");
    expect(h.from).toHaveBeenCalledWith("eq", "status", "pendente");
  });

  it("quem não pode decidir: 0 e nenhuma consulta à tabela", async () => {
    h.pode.mockResolvedValue(false);
    await expect(contarPendentesDoMenu("obra-1")).resolves.toBe(0);
    expect(h.from).not.toHaveBeenCalled();
  });

  it("sem obra aberta: 0, sem permissão nem consulta", async () => {
    await expect(contarPendentesDoMenu(null)).resolves.toBe(0);
    expect(h.pode).not.toHaveBeenCalled();
    expect(h.from).not.toHaveBeenCalled();
  });

  it("falha da consulta: 0 (menu sem selo)", async () => {
    h.contar.mockResolvedValue({ count: null, error: { message: "falhou" } });
    await expect(contarPendentesDoMenu("obra-1")).resolves.toBe(0);
  });

  it("exceção na consulta ou na permissão: 0, sem quebrar o menu", async () => {
    h.contar.mockRejectedValue(new Error("rede"));
    await expect(contarPendentesDoMenu("obra-1")).resolves.toBe(0);
    h.pode.mockRejectedValue(new Error("rpc"));
    await expect(contarPendentesDoMenu("obra-1")).resolves.toBe(0);
  });
});
