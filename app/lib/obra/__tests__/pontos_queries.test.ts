import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  listAccessibleObras: vi.fn(),
  warn: vi.fn(),
  linhas: {} as Record<string, { ok: true; rows: unknown[] } | { ok: false; error: unknown }>,
  contagens: {} as Record<string, { count: number | null; error: unknown }>,
  filtrosContagem: [] as Record<string, unknown>[],
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ listAccessibleObras: h.listAccessibleObras, requireUser: () => Promise.resolve({ id: "u1" }) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: h.warn, error: vi.fn() } }));
vi.mock("@/lib/db/paginar", () => ({
  lerPaginado: async (montar: () => { tabela: string }) => h.linhas[montar().tabela],
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => ({
      select: (_cols: string, opts?: { head?: boolean }) => {
        if (!opts?.head) {
          const leitura = { tabela, is: () => leitura, eq: () => leitura };
          return leitura;
        }
        const q: Record<string, unknown> = { tabela };
        const chain = {
          is: (c: string, v: unknown) => { q[`is:${c}`] = v; return chain; },
          eq: (c: string, v: unknown) => { q[c] = v; return chain; },
          in: (c: string, v: unknown) => { q[c] = v; return chain; },
          then: (ok: (r: unknown) => unknown, ko: (e: unknown) => unknown) => {
            h.filtrosContagem.push(q);
            const chave = q.tipo === "pedreira" ? "pedreiras" : tabela;
            return Promise.resolve(h.contagens[chave]).then(ok, ko);
          },
        };
        return chain;
      },
    }),
  }),
}));

import {
  carregarContagemCamadas, carregarPontosMateriais, montarFuro, montarJazida, montarUsina,
} from "../pontos_queries";
import { carregarPontosAction } from "../actions";
import { SEM_ANALISE } from "@/lib/domain/obra/pontos";

beforeEach(() => {
  vi.clearAllMocks();
  h.filtrosContagem.length = 0;
  h.listAccessibleObras.mockResolvedValue([{ id: "o1", projeto_id: "p1" }]);
  h.linhas = {
    sondagem: { ok: true, rows: [{ id: "s1", codigo: "SP-01", tipo: "spt", status: "conferida", origem_dado: "concessao", rodovia: "BR-116/BA", km: "120.5", prof_final_m: 8, projeto_id: "p1", geom: { type: "Point", coordinates: [-39, -9] } }] },
    jazida: { ok: true, rows: [{ id: "j1", nome_curto: "Jazida A", codigo: "J-01", tipo: "jazida", municipio: "Feira", uf: "BA", rodovia: null, km_ref: null, latitude: -12, longitude: -39, confianca_localizacao: "alta", jazida_analise: [] }] },
    usina: { ok: true, rows: [
      { id: "u1", nome_fantasia: "Usina X", razao_social: null, municipio: null, uf: null, latitude: -10, longitude: -38, usina_obra: [{ obra_id: "o1" }] },
      { id: "u2", nome_fantasia: "Fora", razao_social: null, municipio: null, uf: null, latitude: -10, longitude: -38, usina_obra: [{ obra_id: "oX" }] },
    ] },
  };
  h.contagens = {
    sondagem: { count: 7, error: null }, jazida: { count: 3, error: null },
    pedreiras: { count: 2, error: null }, usina: { count: 1, error: null },
  };
});

describe("montarFuro", () => {
  it("ponto GeoJSON vira coord; camada e campos do furo", () => {
    const p = montarFuro(h.linhas.sondagem.ok ? (h.linhas.sondagem.rows[0] as Record<string, unknown>) : {});
    expect(p).toMatchObject({ id: "s1", camada: "furos", titulo: "SP-01", coord: [-39, -9], km: 120.5, projeto_id: "p1", furo_tipo: "spt", furo_status: "conferida", furo_origem: "concessao" });
    expect(p.detalhe).toContain("km");
  });
  it("geom nula ou malformada vira coord null sem lançar", () => {
    expect(montarFuro({ id: "s", codigo: "X", geom: null }).coord).toBeNull();
    expect(montarFuro({ id: "s", codigo: "X", geom: { coordinates: ["a"] } }).coord).toBeNull();
  });
});

describe("montarJazida", () => {
  const base = { id: "j", nome_curto: "J", codigo: null, tipo: "jazida", latitude: -8, longitude: -39, jazida_analise: [] };
  it("tipo decide a camada", () => {
    expect(montarJazida({ ...base, tipo: "pedreira" }).camada).toBe("pedreiras");
    expect(montarJazida({ ...base, tipo: "emprestimo" }).camada).toBe("jazidas");
  });
  it("status da análise ativa, de maior revisão; sem análise = SEM_ANALISE", () => {
    const analises = [
      { status_tecnico: "inconclusiva_para_pavimento", revisao: 1, ativa: false, excluido_em: null },
      { status_tecnico: "apta_para_pavimento", revisao: 2, ativa: true, excluido_em: null },
    ];
    expect(montarJazida({ ...base, jazida_analise: analises }).jazida_status).toBe("apta_para_pavimento");
    expect(montarJazida(base).jazida_status).toBe(SEM_ANALISE);
    expect(montarJazida({ ...base, jazida_analise: [{ status_tecnico: null, revisao: 1, ativa: true, excluido_em: null }] }).jazida_status).toBe(SEM_ANALISE);
  });
  it("coordenada só com lat e lng numéricos; texto numérico aceito", () => {
    expect(montarJazida({ ...base, latitude: null }).coord).toBeNull();
    expect(montarJazida({ ...base, latitude: "-8.1", longitude: "-39.2" }).coord).toEqual([-39.2, -8.1]);
  });
});

describe("montarUsina", () => {
  it("projeto vem do mapa da obra; rótulo cai para razão social e 'Usina'", () => {
    const mapa = new Map([["o1", "p1"]]);
    expect(montarUsina({ id: "u", nome_fantasia: "UF", latitude: -1, longitude: -2 }, "o1", mapa)).toMatchObject({ projeto_id: "p1", titulo: "UF", camada: "usinas", obra_id: "o1" });
    expect(montarUsina({ id: "u", nome_fantasia: null, razao_social: "RS" }, "o1", mapa).titulo).toBe("RS");
    expect(montarUsina({ id: "u", nome_fantasia: null, razao_social: null }, "o1", mapa).titulo).toBe("Usina");
  });
});

describe("carregarPontosMateriais", () => {
  it("junta as três leituras e descarta usina de obra inacessível", async () => {
    const r = await carregarPontosMateriais();
    expect(r?.map((p) => p.id)).toEqual(["s1", "j1", "u1"]);
  });
  it("T-250: usina com obra_id nulo entra pelo vínculo usina_obra (obra acessível)", async () => {
    h.linhas.usina = { ok: true, rows: [
      { id: "u3", nome_fantasia: "Do cliente", razao_social: null, municipio: null, uf: null, latitude: -10, longitude: -38, usina_obra: [{ obra_id: "oX" }, { obra_id: "o1" }] },
      { id: "u4", nome_fantasia: "Fora", razao_social: null, municipio: null, uf: null, latitude: -10, longitude: -38, usina_obra: [{ obra_id: "oX" }] },
      // sem vínculo: não há obra para atribuir; o `obra_id` de origem não é mais lido
      { id: "u5", nome_fantasia: "Solta", razao_social: null, municipio: null, uf: null, latitude: -10, longitude: -38, obra_id: "o1", usina_obra: [] },
    ] };
    const r = await carregarPontosMateriais();
    const u = r?.find((p) => p.id === "u3");
    expect(u).toMatchObject({ obra_id: "o1", projeto_id: "p1" });
    expect(r?.some((p) => p.id === "u4")).toBe(false);
    expect(r?.some((p) => p.id === "u5")).toBe(false);
  });
  it("falha em qualquer leitura = null (nunca lista parcial)", async () => {
    h.linhas.jazida = { ok: false, error: new Error("x") };
    expect(await carregarPontosMateriais()).toBeNull();
    expect(h.warn).toHaveBeenCalled();
  });
  it("sem sessão = null", async () => {
    h.listAccessibleObras.mockResolvedValue(null);
    expect(await carregarPontosMateriais()).toBeNull();
  });
});

describe("carregarContagemCamadas", () => {
  it("quatro contagens com filtros de tipo e exclusão lógica", async () => {
    expect(await carregarContagemCamadas()).toEqual({ furos: 7, jazidas: 3, pedreiras: 2, usinas: 1 });
    expect(h.filtrosContagem.every((q) => q["is:excluido_em"] === null)).toBe(true);
    expect(h.filtrosContagem.find((q) => q.tipo === "pedreira")).toBeTruthy();
    expect(h.filtrosContagem.find((q) => Array.isArray(q.tipo))?.tipo).toEqual(["jazida", "emprestimo"]);
  });
  it("erro = null", async () => {
    h.contagens.usina = { count: null, error: new Error("x") };
    expect(await carregarContagemCamadas()).toBeNull();
  });
});

describe("carregarPontosAction", () => {
  it("sem sessão devolve ok:false; com dados devolve os pontos", async () => {
    h.listAccessibleObras.mockResolvedValue(null);
    expect(await carregarPontosAction()).toEqual({ ok: false });
    h.listAccessibleObras.mockResolvedValue([{ id: "o1", projeto_id: "p1" }]);
    const r = await carregarPontosAction();
    expect(r.ok && r.pontos.length).toBe(3);
  });
});
