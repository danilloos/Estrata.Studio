import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ ops: [] as unknown[][], resposta: { data: null, error: null } as { data: unknown; error: unknown } }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => {
    const b: Record<string, unknown> = {};
    for (const m of ["from", "select", "eq"]) b[m] = (...a: unknown[]) => (h.ops.push([m, ...a]), b);
    b.maybeSingle = async () => h.resposta;
    return b;
  },
}));

import { lancamentoAtrasado } from "../atraso_queries";

beforeEach(() => {
  h.ops.length = 0;
  h.resposta = { data: null, error: null };
});

describe("lancamentoAtrasado", () => {
  it("procura o registro na tabela dele", async () => {
    h.resposta = { data: { registrado_em: "a", parada_em: "b", recebido_em: "c" }, error: null };
    expect(await lancamentoAtrasado("aplicacao_cbuq", "x")).toEqual({ registradoEm: "a", paradaEm: "b", recebidoEm: "c" });
    expect(h.ops).toContainEqual(["from", "lancamento_atrasado"]);
    expect(h.ops).toContainEqual(["eq", "tabela", "aplicacao_cbuq"]);
    expect(h.ops).toContainEqual(["eq", "registro_id", "x"]);
  });

  it("sem marca ou com erro de leitura: null", async () => {
    expect(await lancamentoAtrasado("saida_carga", "x")).toBeNull();
    h.resposta = { data: null, error: { message: "x" } };
    expect(await lancamentoAtrasado("saida_carga", "x")).toBeNull();
  });
});
