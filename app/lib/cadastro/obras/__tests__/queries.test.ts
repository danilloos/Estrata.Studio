import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ resultado: { data: [] as unknown, error: null as unknown }, chamadas: [] as [string, ...unknown[]][] }));
const warn = vi.hoisted(() => vi.fn());

/** Cadeia do supabase-js: guarda cada chamada e devolve `resultado` quando é esperada. */
function cadeia() {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order"]) {
    c[m] = (...args: unknown[]) => {
      h.chamadas.push([m, ...args]);
      return c;
    };
  }
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve(h.resultado).then(ok);
  return c;
}
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      h.chamadas.push(["from", tabela]);
      return cadeia();
    },
  }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn } }));

import { listarObrasDeArte } from "../queries";

const PROJETO = "11111111-1111-1111-1111-111111111111";

beforeEach(() => {
  h.chamadas = [];
  h.resultado = { data: [], error: null };
  warn.mockReset();
});

describe("listarObrasDeArte", () => {
  it("lê a tabela obra_arte direto (pela RLS), da concessão, ordenada por rodovia, UF e km inicial", async () => {
    await listarObrasDeArte(PROJETO);
    expect(h.chamadas[0]).toEqual(["from", "obra_arte"]);
    expect(h.chamadas).toContainEqual(["eq", "projeto_id", PROJETO]);
    const ordens = h.chamadas.filter((c) => c[0] === "order").map((c) => c[1]);
    expect(ordens).toEqual(["rodovia", "uf", "km_inicial"]);
  });

  it("converte as colunas do banco para os nomes da tela, com números de verdade", async () => {
    h.resultado = {
      data: [
        { id: "a", rodovia: "RD-001", uf: "BA", tipo: "ponte", nome: "Ponte do Rio Claro", km_inicial: "10.000", km_final: "10.120", extensao_m: "120.00" },
        { id: "b", rodovia: "RD-001", uf: "BA", tipo: "passarela", nome: null, km_inicial: 11, km_final: 11.05, extensao_m: null },
      ],
      error: null,
    };
    const r = await listarObrasDeArte(PROJETO);
    expect(r).toEqual({
      ok: true,
      obras: [
        { id: "a", rodovia: "RD-001", uf: "BA", tipo: "ponte", nome: "Ponte do Rio Claro", kmInicial: 10, kmFinal: 10.12, extensaoM: 120 },
        { id: "b", rodovia: "RD-001", uf: "BA", tipo: "passarela", nome: null, kmInicial: 11, kmFinal: 11.05, extensaoM: null },
      ],
    });
  });

  it("erro do banco: ok false e aviso no log", async () => {
    h.resultado = { data: null, error: { code: "42P01", message: "x" } };
    expect(await listarObrasDeArte(PROJETO)).toEqual({ ok: false });
    expect(warn).toHaveBeenCalled();
  });
});
