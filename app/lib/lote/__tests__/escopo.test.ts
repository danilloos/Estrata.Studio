import { describe, it, expect, vi, beforeEach } from "vitest";

/** Escopo "lotes da obra" (T-250 fatia 3): lote antigo da obra + lote novo das usinas que atendem a obra. */

let vinculos: { data: unknown; error: unknown } = { data: [], error: null };
const eqs: Array<[string, unknown]> = [];
const supabase = {
  from: (t: string) => {
    eqs.push(["from", t]);
    const b = {
      select: () => b,
      eq: (c: string, v: unknown) => (eqs.push([c, v]), Promise.resolve(vinculos)),
    };
    return b;
  },
};

vi.mock("server-only", () => ({}));

import { filtroLotesDaObra, volumeNaObra } from "../escopo";

beforeEach(() => {
  eqs.length = 0;
  vinculos = { data: [], error: null };
});

describe("filtroLotesDaObra", () => {
  it("sem usina ligada: só os lotes antigos da obra", async () => {
    expect(await filtroLotesDaObra(supabase as never, "obra-1")).toBe("obra_id.eq.obra-1");
    expect(eqs).toContainEqual(["from", "usina_obra"]);
    expect(eqs).toContainEqual(["obra_id", "obra-1"]);
  });

  it("com usinas ligadas: soma os lotes novos (sem obra) dessas usinas", async () => {
    vinculos = { data: [{ usina_id: "u-1" }, { usina_id: "u-2" }, { usina_id: "u-1" }], error: null };
    expect(await filtroLotesDaObra(supabase as never, "obra-1")).toBe(
      "obra_id.eq.obra-1,and(obra_id.is.null,usina_id.in.(u-1,u-2))"
    );
  });

  it("erro ao ler os vínculos: cai só nos lotes da obra (nunca amplia o escopo)", async () => {
    vinculos = { data: null, error: { message: "x" } };
    expect(await filtroLotesDaObra(supabase as never, "obra-1")).toBe("obra_id.eq.obra-1");
  });
});

describe("volumeNaObra (DECISÃO-80)", () => {
  function cliente(resposta: { data: unknown; error: unknown }) {
    const ops: unknown[][] = [];
    const b: Record<string, unknown> = {};
    for (const op of ["select", "in", "eq", "neq"]) b[op] = (...a: unknown[]) => (ops.push([op, ...a]), b);
    b.then = (r: (v: unknown) => unknown) => Promise.resolve(resposta).then(r);
    return { ops, sb: { from: (t: string) => (ops.push(["from", t]), b) } };
  }
  const lotes = [
    { id: "novo", obra_id: null, quantidade_usinada_t: 15 },
    { id: "antigo", obra_id: "A", quantidade_usinada_t: 7 },
  ];

  it("lê a soma por lote e obra feita no banco (view; a Data API corta em 1000 linhas)", async () => {
    const { ops, sb } = cliente({ data: [{ lote_id: "novo", quantidade_t: "10.000" }], error: null });
    const r = await volumeNaObra(sb as never, "A", lotes);
    expect(r.map((l) => l.quantidade_usinada_t)).toEqual([10, 7]);
    expect(ops).toContainEqual(["from", "vw_saida_volume_obra"]);
    expect(ops).toContainEqual(["select", "lote_id, quantidade_t"]);
    expect(ops).toContainEqual(["in", "lote_id", ["novo"]]);
    expect(ops).toContainEqual(["eq", "obra_id", "A"]);
    expect(ops.some((o) => o[0] === "from" && o[1] === "saida_carga")).toBe(false);
  });

  it("sem lote novo não consulta; erro na leitura conta 0 (nunca o lote inteiro)", async () => {
    const semNovo = cliente({ data: [], error: null });
    await volumeNaObra(semNovo.sb as never, "A", [lotes[1]]);
    expect(semNovo.ops).toHaveLength(0);
    const erro = cliente({ data: null, error: { message: "x" } });
    expect((await volumeNaObra(erro.sb as never, "A", lotes))[0].quantidade_usinada_t).toBe(0);
  });
});
