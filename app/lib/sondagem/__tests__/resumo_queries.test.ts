import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  sondagem: { data: null as unknown, error: null as unknown },
  perfil: null as unknown,
  ensaios: { porCamada: new Map(), falhou: false } as { porCamada: Map<string, unknown[]>; falhou: boolean },
  ensaiosChamadas: [] as string[][],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => {
    const c: Record<string, unknown> = {};
    for (const op of ["select", "eq", "is"]) c[op] = () => c;
    c.maybeSingle = async () => h.sondagem;
    return { from: () => c };
  },
}));
vi.mock("../perfil_queries", () => ({ carregarFurosPerfil: async () => h.perfil }));
vi.mock("../ensaios", () => ({
  listEnsaiosPorCamadas: async (ids: string[]) => {
    h.ensaiosChamadas.push(ids);
    return h.ensaios;
  },
}));

import { carregarResumoFuro } from "../resumo_queries";

const linha = {
  projeto_id: "p1",
  codigo: "SP-01",
  tipo: "spt",
  rodovia: "BR-116",
  km: "10.5",
  prof_final_m: "8",
  data_fim: null,
  data_inicio: "2026-05-01",
  data_documento: null,
  executora: "Geo Ltda",
};

const perfil = (camadas: Record<string, unknown>[], na: Record<string, unknown>[] = [], naProf: number | null = null) => ({
  furos: [{ id: "f1", naProf }],
  detalhes: { f1: { camadas, na } },
  unidades: [{ id: "u1" }],
  erros: [],
  falhaFuros: false,
});

const cbr = (extra: Record<string, unknown> = {}) => ({
  id: "e1",
  tipo: "compactacao_isc_cbr",
  data: "2026-11-03T00:00:00Z",
  criado_em: "2026-11-03T10:00:00Z",
  resultado_valor: 12,
  resultado_unidade: "%",
  ...extra,
});

beforeEach(() => {
  h.sondagem = { data: linha, error: null };
  h.perfil = perfil([{ id: "c1", prof_de_m: 0, funcao_pavimento: "base" }]);
  h.ensaios = { porCamada: new Map(), falhou: false };
  h.ensaiosChamadas = [];
});

describe("carregarResumoFuro", () => {
  it("furo não encontrado (ou escondido pelo RLS) devolve null", async () => {
    h.sondagem = { data: null, error: null };
    expect(await carregarResumoFuro("f1")).toBeNull();
    h.sondagem = { data: null, error: { message: "boom" } };
    expect(await carregarResumoFuro("f1")).toBeNull();
  });

  it("perfil sem o furo devolve null", async () => {
    h.perfil = { furos: [], detalhes: {}, unidades: [], erros: [], falhaFuros: false };
    expect(await carregarResumoFuro("f1")).toBeNull();
  });

  it("sem camada de subleito: sem_subleito e nenhuma leitura de ensaio", async () => {
    const r = await carregarResumoFuro("f1");
    expect(r?.cbr).toEqual({ estado: "sem_subleito" });
    expect(h.ensaiosChamadas).toHaveLength(0);
    expect(r).toMatchObject({ codigo: "SP-01", rodovia: "BR-116", km: 10.5, profundidadeM: 8, data: "2026-05-01", nCamadas: 1, na: null });
  });

  it("subleito sem ensaio: sem_ensaio", async () => {
    h.perfil = perfil([{ id: "c2", prof_de_m: 1, funcao_pavimento: "subleito" }]);
    const r = await carregarResumoFuro("f1");
    expect(r?.cbr).toEqual({ estado: "sem_ensaio" });
    expect(h.ensaiosChamadas).toEqual([["c2"]]);
  });

  it("valor numérico encontrado", async () => {
    h.perfil = perfil([{ id: "c2", prof_de_m: 1, funcao_pavimento: "subleito" }], [{ tipo: "24h" }], 3.2);
    h.ensaios = { porCamada: new Map([["c2", [cbr(), cbr({ id: "e0", tipo: "rice" })]]]), falhou: false };
    const r = await carregarResumoFuro("f1");
    expect(r?.cbr).toEqual({ estado: "ok", valor: 12, unidade: "%", data: "2026-11-03T00:00:00Z", camada: "c2" });
    expect(r?.na).toEqual({ profM: 3.2, naoEncontrado: false });
  });

  it("valor textual encontrado", async () => {
    h.perfil = perfil([{ id: "c2", prof_de_m: 1, funcao_pavimento: "subleito" }]);
    h.ensaios = { porCamada: new Map([["c2", [cbr({ resultado_valor: "> 20", resultado_unidade: null })]]]), falhou: false };
    const r = await carregarResumoFuro("f1");
    expect(r?.cbr).toMatchObject({ estado: "ok", valor: "> 20", unidade: "%" });
  });

  it("falha na leitura dos ensaios não derruba o resumo", async () => {
    h.perfil = perfil([{ id: "c2", prof_de_m: 1, funcao_pavimento: "subleito" }]);
    h.ensaios = { porCamada: new Map(), falhou: true };
    const r = await carregarResumoFuro("f1");
    expect(r?.cbr).toEqual({ estado: "falhou" });
    expect(r?.codigo).toBe("SP-01");
  });
});
