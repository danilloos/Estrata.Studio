import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  filas: {} as Record<string, { data: unknown; error: unknown }[]>,
  vistos: [] as string[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      const reg =
        (op: string) =>
        (...a: unknown[]) => {
          h.vistos.push(`${tabela}.${op}(${a.map((x) => (Array.isArray(x) ? x.join("|") : String(x))).join(",")})`);
          return c;
        };
      for (const op of ["select", "eq", "in", "is", "order", "range"]) c[op] = reg(op);
      const prox = () => h.filas[tabela]?.shift() ?? { data: null, error: null };
      c.maybeSingle = async () => prox();
      c.then = (ok: (v: unknown) => unknown) => Promise.resolve(prox()).then(ok);
      return c;
    },
  }),
}));

import { hrefRegistrarEnsaioCamada, listEnsaiosPorCamadas, resolverRefCamada, rotuloCamada } from "../ensaios";

const ens = (id: string, refId: string, extra: Record<string, unknown> = {}) => ({
  id,
  data: "2026-10-01T00:00:00Z",
  familia: "solos_agregados",
  etapa: "laboratorio",
  ref_tipo: "sondagem_camada",
  ref_id: refId,
  ref_label: "SP-001 · 0,00–1,00 m",
  tipo: "compactacao_isc_cbr",
  norma: null,
  resultado: { valor: 12.5, unidade: "%" },
  parecer: "aprovado",
  responsavel: null,
  laboratorio: null,
  criado_em: "2026-10-01T00:00:00Z",
  ...extra,
});

beforeEach(() => {
  h.filas = {};
  h.vistos = [];
});

describe("listEnsaiosPorCamadas", () => {
  it("sem camadas não consulta nada", async () => {
    const r = await listEnsaiosPorCamadas([]);
    expect(r.porCamada.size).toBe(0);
    expect(r.falhou).toBe(false);
    expect(h.vistos).toHaveLength(0);
  });

  it("agrupa por ref_id, filtra ref_tipo e pagina até a página vazia avançando pelo recebido", async () => {
    h.filas.ensaio = [
      { data: [ens("e1", "c1"), ens("e2", "c1")], error: null },
      { data: [ens("e3", "c2")], error: null },
      { data: [], error: null },
    ];
    const r = await listEnsaiosPorCamadas(["c1", "c2", "c1"]);
    expect(r.falhou).toBe(false);
    expect(r.porCamada.get("c1")?.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(r.porCamada.get("c2")?.map((e) => e.id)).toEqual(["e3"]);
    expect(r.porCamada.get("c1")?.[0]).toMatchObject({ resultado_valor: 12.5, resultado_unidade: "%", parecer: "aprovado" });
    expect(h.vistos).toContain("ensaio.eq(ref_tipo,sondagem_camada)");
    expect(h.vistos).toContain("ensaio.in(ref_id,c1|c2)");
    expect(h.vistos.filter((v) => v.startsWith("ensaio.range"))).toEqual([
      "ensaio.range(0,499)",
      "ensaio.range(2,501)",
      "ensaio.range(3,502)",
    ]);
  });

  it("divide em lotes de ids", async () => {
    const ids = Array.from({ length: 170 }, (_, i) => `c${i}`);
    h.filas.ensaio = [
      { data: [], error: null },
      { data: [], error: null },
      { data: [], error: null },
    ];
    await listEnsaiosPorCamadas(ids);
    const ins = h.vistos.filter((v) => v.startsWith("ensaio.in"));
    expect(ins).toHaveLength(3);
    expect(ins[0].replace("ensaio.in(ref_id,", "").split("|")).toHaveLength(80);
    expect(ins[2].replace("ensaio.in(ref_id,", "").split("|")).toHaveLength(10);
  });

  it("erro numa página marca falhou e descarta o lote", async () => {
    h.filas.ensaio = [
      { data: [ens("e1", "c1")], error: null },
      { data: null, error: { message: "timeout" } },
    ];
    const r = await listEnsaiosPorCamadas(["c1"]);
    expect(r.falhou).toBe(true);
    expect(r.porCamada.size).toBe(0);
  });
});

describe("rótulo, link e resolução da referência", () => {
  it("rótulo 'SP-001 · 1,00–2,45 m · descrição' e descrição truncada", () => {
    expect(rotuloCamada({ codigo: "SP-001", prof_de_m: 1, prof_ate_m: 2.45, descricao: "Areia fina" })).toBe(
      "SP-001 · 1,00–2,45 m · Areia fina"
    );
    const longo = rotuloCamada({ codigo: "SP-001", prof_de_m: 0, prof_ate_m: 1, descricao: "x".repeat(60) });
    expect(longo.endsWith("…")).toBe(true);
    expect(longo.split(" · ")[2]).toHaveLength(40);
  });

  it("deep-link igual ao da jazida, com ref_tipo=sondagem_camada", () => {
    expect(hrefRegistrarEnsaioCamada("abc", "SP-001 · 0,00–1,00 m")).toBe(
      `/ensaios?action=addEnsaio&ref_tipo=sondagem_camada&ref_id=abc&ref_label=${encodeURIComponent("SP-001 · 0,00–1,00 m")}`
    );
  });

  it("resolverRefCamada: rótulo + href do furo; null quando a camada não é visível", async () => {
    h.filas.sondagem_camada = [
      { data: { id: "c1", sondagem_id: "s9", prof_de_m: "1.00", prof_ate_m: "2.45", descricao: "Argila" }, error: null },
    ];
    h.filas.sondagem = [{ data: { codigo: "SP-001" }, error: null }];
    expect(await resolverRefCamada("c1")).toEqual({
      rotulo: "SP-001 · 1,00–2,45 m · Argila",
      href: "/sondagens/s9",
      sondagemId: "s9",
    });
    expect(await resolverRefCamada("c2")).toBeNull();
  });
});
