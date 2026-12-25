import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({
  marcos: [] as unknown[],
  marcosErro: null as unknown,
  paginas: [] as [number, number][],
  lidos: [] as string[],
  falhaTrecho: "",
  superficie: [] as unknown[],
  amostras: [] as unknown[],
  rpcs: [] as unknown[][],
  rpcErro: false,
}));

/** Cadeia do supabase-js: devolve linhas por tabela; `eixo_perfil` por trecho (`.eq("trecho_snv", x)`) e fonte. */
function cadeia(tabela: string) {
  const f: Record<string, string> = {};
  let faixa: [number, number] | null = null;
  const c: Record<string, unknown> = {};
  for (const m of ["select", "is", "order", "limit"]) c[m] = () => c;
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
    if (tabela === "superficie") return Promise.resolve({ data: h.superficie, error: null }).then(ok);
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
  createServerClient: async () => ({
    from: cadeia,
    rpc: async (nome: string, args: unknown) => {
      h.rpcs.push([nome, args]);
      if (nome === "superficie_perfil_no_eixo" && h.rpcErro) return { data: null, error: { code: "54000", message: "x" } };
      return { data: nome === "superficie_perfil_no_eixo" ? h.amostras : [], error: null };
    },
  }),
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
  h.superficie = [];
  h.amostras = [];
  h.rpcs = [];
  h.rpcErro = false;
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

  describe("terreno da superfície carregada", () => {
    const SUP = [{ id: "55555555-5555-5555-5555-555555555555", nome: "Terreno de teste", versao: 1, dt_levantamento: "2026-01-10", publicada_em: "2026-02-01T10:00:00Z" }];
    const am = (km: number, cota_m: number | null) => ({ km, cota_m, norte_m: 1, leste_m: 2, dt_levantamento: cota_m === null ? null : "2026-01-10" });

    it("sem projetoId (ou sem superfície publicada): o terreno é o antigo e nada é lido da superfície", async () => {
      const r = await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 10, 11);
      expect(r.ok && r.dados.terrenoSuperficie).toBeUndefined();
      expect(h.rpcs.filter(([n]) => n === "superficie_perfil_no_eixo")).toHaveLength(0);
      const r2 = await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 10, 11, PROJETO);
      expect(r2.ok && r2.dados.terrenoSuperficie).toBeUndefined();
      expect(r2.ok && r2.dados.terreno.map((p) => p.km)).toEqual([10, 11]);
    });

    it("com superfície publicada: o terreno vem das amostras (lacuna fica em branco) e a origem leva a data; o projeto segue o mesmo", async () => {
      h.superficie = SUP;
      h.amostras = [am(10, 70), am(10.02, null), am(10.04, 72)];
      const r = await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 10, 11, PROJETO);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(h.rpcs).toContainEqual(["superficie_perfil_no_eixo", { p_superficie: SUP[0].id, p_eixo: EIXO, p_km_ini: 10, p_km_fim: 11, p_passo_m: 20, p_raio_m: 5 }]);
      expect(r.dados.terreno.map((p) => [p.km, p.cota, p.quebraAntes === true])).toEqual([[10, 70, false], [10.04, 72, true]]);
      expect(r.dados.terrenoSuperficie).toEqual({ nome: "Terreno de teste", dtLevantamento: "2026-01-10", temLacuna: true });
      expect(r.dados.projeto.map((p) => p.km)).toEqual([10.5]);
    });

    it("superfície sem nenhuma medida no intervalo: fica o terreno antigo", async () => {
      h.superficie = SUP;
      h.amostras = [am(10, null), am(10.02, null)];
      const r = await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 10, 11, PROJETO);
      expect(r.ok && r.dados.terrenoSuperficie).toBeUndefined();
      expect(r.ok && r.dados.terreno.map((p) => p.km)).toEqual([10, 11]);
      expect(r.ok && r.dados.superficieAviso).toBe("nao_cobre");
    });

    it("superfície publicada com a leitura falhando: fica o terreno antigo e o aviso 'indisponivel' (nunca em silêncio)", async () => {
      h.superficie = SUP;
      h.rpcErro = true;
      const r = await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 10, 11, PROJETO);
      expect(r.ok && r.dados.terrenoSuperficie).toBeUndefined();
      expect(r.ok && r.dados.terreno.map((p) => p.km)).toEqual([10, 11]);
      expect(r.ok && r.dados.superficieAviso).toBe("indisponivel");
    });

    it("sem superfície publicada: nenhum aviso; com terreno medido: nenhum aviso", async () => {
      const sem = await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 10, 11, PROJETO);
      expect(sem.ok && sem.dados.superficieAviso).toBeUndefined();
      h.superficie = SUP;
      h.amostras = [am(10, 70)];
      const com = await carregarIntervaloPerfil(EIXO, TRECHOS, MARCOS, 10, 11, PROJETO);
      expect(com.ok && com.dados.terrenoSuperficie).toBeDefined();
      expect(com.ok && com.dados.superficieAviso).toBeUndefined();
    });
  });
});
