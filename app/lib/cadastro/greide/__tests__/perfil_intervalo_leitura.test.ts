import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({
  marcos: [] as unknown[],
  marcosErro: null as unknown,
  paginas: [] as [number, number][],
  lidos: [] as string[],
  falhaTrecho: "",
}));

/** Cadeia do supabase-js: devolve linhas por tabela; `eixo_perfil` por trecho (`.eq("trecho_snv", x)`) e fonte. */
function cadeia(tabela: string) {
  const f: Record<string, string> = {};
  let faixa: [number, number] | null = null;
  const c: Record<string, unknown> = {};
  for (const m of ["select", "is", "order"]) c[m] = () => c;
  c.eq = (col: string, v: string) => {
    f[col] = v;
    return c;
  };
  c.range = (a: number, b: number) => {
    faixa = [a, b];
    h.paginas.push([a, b]);
    return c;
  };
  c.then = (ok: (v: unknown) => unknown) => {
    if (tabela === "malha_marco") {
      const [a, b] = faixa ?? [0, 99999];
      return Promise.resolve({ data: h.marcosErro ? null : h.marcos.slice(a, b + 1), error: h.marcosErro }).then(ok);
    }
    if (tabela === "eixo_perfil") {
      if (f.fonte === "topografia") h.lidos.push(f.trecho_snv);
      if (h.falhaTrecho === f.trecho_snv) return Promise.resolve({ data: null, error: { message: "x" } }).then(ok);
      const dados =
        f.fonte === "topografia"
          ? f.trecho_snv === "A"
            ? [
                { km: 100, cota_m: 50, desatualizado: false, datum_vertical: "elipsoidal" },
                { km: 101, cota_m: 51, desatualizado: false, datum_vertical: "elipsoidal" },
              ]
            : [{ km: 0.25, cota_m: 60, desatualizado: false, datum_vertical: "elipsoidal" }]
          : [];
      return Promise.resolve({ data: dados, error: null }).then(ok);
    }
    if (tabela === "eixo_greide_piv") {
      const dados =
        f.trecho_snv === "A"
          ? [{ cenario: "PLANEJADO", km_piv: 100.5, cota_piv: 50.5, comp_curva_m: 0, rampa_entrada_pct: null, rampa_saida_pct: null, km_pcv: null, km_ptv: null, tipo_curva: null, valor_k: null },
             { cenario: "EXECUTADO", km_piv: 100.7, cota_piv: 99, comp_curva_m: 0, rampa_entrada_pct: null, rampa_saida_pct: null, km_pcv: null, km_ptv: null, tipo_curva: null, valor_k: null }]
          : [];
      return Promise.resolve({ data: dados, error: null }).then(ok);
    }
    return Promise.resolve({ data: [], error: null }).then(ok);
  };
  return c;
}
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ from: cadeia, rpc: async () => ({ data: [], error: null }) }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));

import { carregarIntervaloPerfil, listarMarcosDoEixo } from "../queries";

const EIXO = "44444444-4444-4444-4444-444444444444";
const PROJETO = "11111111-1111-1111-1111-111111111111";
const TRECHOS = [
  { trecho_snv: "A", km_snv_ini: 100, km_snv_fim: 102 },
  { trecho_snv: "B", km_snv_ini: 0, km_snv_fim: 0.5 },
];
const MARCOS = [
  { kmConc: 10, kmSnv: 100, trechoSnv: "A" },
  { kmConc: 12, kmSnv: 102, trechoSnv: "A" },
  { kmConc: 12.5, kmSnv: 0, trechoSnv: "B" },
  { kmConc: 13, kmSnv: 0.5, trechoSnv: "B" },
];

beforeEach(() => {
  h.marcos = [];
  h.marcosErro = null;
  h.paginas = [];
  h.lidos = [];
  h.falhaTrecho = "";
});

describe("listarMarcosDoEixo", () => {
  it("lê os marcos em páginas e converte km, km SNV e trecho (vazio vira nulo)", async () => {
    h.marcos = Array.from({ length: 1500 }, (_, i) => ({ km: String(i), km_snv: i % 2 === 0 ? i + 0.5 : null, trecho_snv: i % 2 === 0 ? " T1 " : "" }));
    const r = await listarMarcosDoEixo(PROJETO, "BR-999", "BA");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.marcos).toHaveLength(1500);
    expect(r.marcos[0]).toMatchObject({ kmConc: 0, kmSnv: 0.5, trechoSnv: "T1" });
    expect(r.marcos[1]).toMatchObject({ kmConc: 1, kmSnv: null, trechoSnv: null });
    expect(h.paginas.length).toBeGreaterThanOrEqual(2);
  });
  it("traz a zona e o trecho homogêneo de cada marco (vazio vira nulo)", async () => {
    h.marcos = [
      { km: "0", km_snv: 1, trecho_snv: "T1", zona: "Rural", th: " TH-01 " },
      { km: "0.02", km_snv: 1.02, trecho_snv: "T1", zona: "", th: null },
    ];
    const r = await listarMarcosDoEixo(PROJETO, "BR-999", "BA");
    expect(r.ok && r.marcos).toEqual([
      { kmConc: 0, kmSnv: 1, trechoSnv: "T1", zona: "Rural", th: "TH-01" },
      { kmConc: 0.02, kmSnv: 1.02, trechoSnv: "T1", zona: null, th: null },
    ]);
  });
  it("falha de leitura: não ok", async () => {
    h.marcosErro = { message: "x" };
    expect((await listarMarcosDoEixo(PROJETO, "BR-999", "BA")).ok).toBe(false);
  });
});

describe("carregarIntervaloPerfil", () => {
  it("lê só os trechos que o intervalo toca, junta e converte; projeto é só o PLANEJADO", async () => {
    const r = await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 10, 11);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(h.lidos).toEqual(["A"]);
    expect(r.dados.trechos.map((t) => t.trecho)).toEqual(["A"]);
    expect(r.dados.terreno.map((p) => p.km)).toEqual([10, 11]);
    expect(r.dados.projeto.map((p) => p.km)).toEqual([10.5]);
    expect(r.dados.datums).toEqual(["elipsoidal"]);
  });
  it("intervalo que cruza dois trechos lê os dois", async () => {
    const r = await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 11, 13);
    expect(r.ok && r.dados.trechos.map((t) => t.trecho)).toEqual(["A", "B"]);
    expect([...h.lidos].sort()).toEqual(["A", "B"]);
    expect(r.ok && r.dados.terreno.map((p) => p.km)).toEqual([11, 12.75]);
  });
  it("falha em um trecho: não ok", async () => {
    h.falhaTrecho = "B";
    expect((await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 11, 13)).ok).toBe(false);
  });
});
