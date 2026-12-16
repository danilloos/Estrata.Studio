import { describe, it, expect, vi, beforeEach } from "vitest";

// Fatia 2: as abertas trazem camada e dono (criado_por); o último uso do apontador sai da última aplicação dele.
const h = vi.hoisted(() => ({ resposta: { data: [] as unknown, error: null as unknown }, chamadas: [] as [string, unknown[]][] }));

function cadeia(): unknown {
  const p: Record<string, unknown> = {};
  const proxy: unknown = new Proxy(p, {
    get(_t, nome: string) {
      if (nome === "then") return (ok: (v: unknown) => void) => ok(h.resposta);
      return (...args: unknown[]) => {
        h.chamadas.push([nome, args]);
        return proxy;
      };
    },
  });
  return proxy;
}
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ from: () => cadeia() }) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("server-only", () => ({}));

import { listAplicacoesAbertas, listAplicacoesAbertasDaObra, listAplicacoesParaFechar, ultimoUsoDoApontador } from "../queries";

beforeEach(() => {
  h.chamadas.length = 0;
  h.resposta = { data: [], error: null };
});

describe("listAplicacoesAbertas", () => {
  it("pede camada e dono e devolve os dois", async () => {
    h.resposta = {
      data: [{
        id: "a1", data_aplicacao: "2026-12-16", trecho_id: "t1", motivo_aplicacao: "reforco", espessura_mm: "45", quantidade_t: "18",
        camada_pavimento: "Binder", criado_por: "u1", trecho: { rodovia: "BR-116", km_inicial: 410, km_final: 420 },
      }],
      error: null,
    };
    const r = await listAplicacoesAbertas("obra-1", "2026-12-16");
    const select = h.chamadas.find(([n]) => n === "select")![1][0] as string;
    expect(select).toMatch(/camada_pavimento/);
    expect(select).toMatch(/criado_por/);
    expect(r[0]).toMatchObject({ id: "a1", camada: "Binder", criadoPor: "u1", espessuraMm: 45, quantidadeT: 18 });
  });

  it("fatia 4: pede o momento da abertura (criado_em) e a data, nas abertas de hoje e nas de dias anteriores", async () => {
    h.resposta = {
      data: [{
        id: "a1", data_aplicacao: "2026-12-15", criado_em: "2026-12-15T23:10:00+00:00", trecho_id: "t1", motivo_aplicacao: "reforco",
        espessura_mm: 45, quantidade_t: 18, camada_pavimento: null, criado_por: "u1", trecho: null,
      }],
      error: null,
    };
    const hoje = await listAplicacoesAbertas("obra-1", "2026-12-16");
    expect(h.chamadas.find(([n]) => n === "select")![1][0] as string).toMatch(/criado_em/);
    expect(hoje[0]).toMatchObject({ data: "2026-12-15", abertaEm: "2026-12-15T23:10:00+00:00" });
    h.chamadas.length = 0;
    const antes = await listAplicacoesParaFechar("obra-1", "2026-12-16");
    expect(antes[0]).toMatchObject({ data: "2026-12-15", abertaEm: "2026-12-15T23:10:00+00:00" });
  });

  it("fatia 4: todas as abertas da obra (sem filtro de dia) para o aviso do gestor", async () => {
    h.resposta = {
      data: [{
        id: "a1", data_aplicacao: "2026-12-10", criado_em: "2026-12-10T10:00:00+00:00", trecho_id: "t1", motivo_aplicacao: "reforco",
        espessura_mm: 45, quantidade_t: 3, camada_pavimento: null, criado_por: "u1", trecho: { rodovia: "BR-116", km_inicial: 410, km_final: 420 },
      }],
      error: null,
    };
    const r = await listAplicacoesAbertasDaObra("obra-1");
    const eqs = h.chamadas.filter(([n]) => n === "eq").map(([, a]) => a);
    expect(eqs).toContainEqual(["obra_id", "obra-1"]);
    expect(eqs).toContainEqual(["por_descarga", true]);
    expect(h.chamadas.some(([n]) => n === "lt" || n === "gte" || n === "lte")).toBe(false);
    expect(eqs.some(([c]) => c === "data_aplicacao")).toBe(false);
    expect(r[0]).toMatchObject({ id: "a1", data: "2026-12-10", abertaEm: "2026-12-10T10:00:00+00:00", trecho: "BR-116 km 410+000" });
  });

  it("camada vazia vira nulo", async () => {
    h.resposta = {
      data: [{ id: "a1", data_aplicacao: "2026-12-16", trecho_id: "t1", motivo_aplicacao: "reforco", espessura_mm: 45, quantidade_t: 0,
        camada_pavimento: null, criado_por: null, trecho: null }],
      error: null,
    };
    const r = await listAplicacoesAbertas("obra-1", "2026-12-16");
    expect(r[0]).toMatchObject({ camada: null, criadoPor: null });
  });
});

describe("ultimoUsoDoApontador", () => {
  it("filtra pela obra, por descarga e pelo criador; devolve trecho, motivo e espessura", async () => {
    h.resposta = { data: [{ trecho_id: "t1", motivo_aplicacao: "reforco", espessura_mm: "45" }], error: null };
    const r = await ultimoUsoDoApontador("obra-1", "u1");
    expect(r).toEqual({ trechoId: "t1", motivo: "reforco", espessuraMm: 45 });
    const eqs = h.chamadas.filter(([n]) => n === "eq").map(([, a]) => a);
    expect(eqs).toContainEqual(["obra_id", "obra-1"]);
    expect(eqs).toContainEqual(["por_descarga", true]);
    expect(eqs).toContainEqual(["criado_por", "u1"]);
    expect(h.chamadas.find(([n]) => n === "limit")![1]).toEqual([1]);
  });

  it("nunca abriu: nulo; erro do banco: nulo", async () => {
    expect(await ultimoUsoDoApontador("obra-1", "u1")).toBeNull();
    h.resposta = { data: null, error: { message: "x" } };
    expect(await ultimoUsoDoApontador("obra-1", "u1")).toBeNull();
  });
});
