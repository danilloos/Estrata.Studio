import { describe, it, expect, vi, beforeEach } from "vitest";

/** T-281 G: leitura dos acessos da obra (bloco da home) e da obra principal (aviso no acesso). */
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const h = vi.hoisted(() => ({
  proprio: { data: null as unknown, error: null as unknown },
  acessos: { data: [] as unknown, error: null as unknown },
  principal: { data: null as unknown, error: null as unknown },
  filtros: [] as [string, unknown][],
}));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => ({
      select: (colunas: string) => {
        const b: Record<string, unknown> = {};
        const lista = colunas.startsWith("id, nome, obra_faixa");
        const principal = colunas === "id, nome";
        b.eq = (c: string, v: unknown) => { h.filtros.push([c, v]); return b; };
        b.is = () => b;
        b.order = () => b;
        b.maybeSingle = async () => (principal ? h.principal : h.proprio);
        b.then = (ok: (v: unknown) => unknown) => Promise.resolve(lista ? h.acessos : h.proprio).then(ok);
        return b;
      },
    }),
  }),
}));

import { getHomeAcessos } from "../queries";

const VAZIO = { acessos: [], principal: null, pacote: null, provisoria: false };

beforeEach(() => {
  h.proprio = { data: { obra_principal_id: null }, error: null };
  h.acessos = { data: [], error: null };
  h.principal = { data: null, error: null };
  h.filtros.length = 0;
});

describe("getHomeAcessos (T-281 G)", () => {
  it("obra principal com acessos: lista id, nome e km da 1ª faixa", async () => {
    h.acessos = {
      data: [
        { id: "a2", nome: "Acesso Sul", obra_faixa: [{ ordem: 2, rodovia: "BA-002", km_inicial: 9, km_final: 9.5 }, { ordem: 1, rodovia: "BA-001", km_inicial: 1, km_final: 1.2 }] },
        { id: "a1", nome: "Acesso Norte", obra_faixa: [] },
      ],
      error: null,
    };
    const r = await getHomeAcessos("o1");
    expect(r.principal).toBeNull();
    expect(r.acessos).toEqual([
      { id: "a2", nome: "Acesso Sul", km: "BA-001 km 1,00–1,20", provisoria: false },
      { id: "a1", nome: "Acesso Norte", km: null, provisoria: false },
    ]);
    expect(h.filtros).toContainEqual(["obra_principal_id", "o1"]);
  });

  it("obra sem acessos: lista vazia e sem principal", async () => {
    expect(await getHomeAcessos("o1")).toEqual(VAZIO);
  });

  it("a obra é um acesso: devolve a principal e não lista acessos", async () => {
    h.proprio = { data: { obra_principal_id: "o9" }, error: null };
    h.principal = { data: { id: "o9", nome: "Obra Principal" }, error: null };
    expect(await getHomeAcessos("a1")).toEqual({ ...VAZIO, principal: { id: "o9", nome: "Obra Principal" } });
  });

  it("principal fora da RLS (sem linha): sem aviso", async () => {
    h.proprio = { data: { obra_principal_id: "o9" }, error: null };
    expect((await getHomeAcessos("a1")).principal).toBeNull();
  });

  it("migration pendente (coluna ausente): resultado vazio, sem lançar", async () => {
    h.proprio = { data: null, error: { code: "42703", message: "column does not exist" } };
    h.acessos = { data: null, error: { code: "42703", message: "column does not exist" } };
    expect(await getHomeAcessos("o1")).toEqual(VAZIO);
  });
});

/** T-282 (DECISÃO-133/134): pacote de acessos do trecho e localização provisória. */
describe("getHomeAcessos (T-282)", () => {
  it("acesso com principal e localização provisória: sinaliza provisoria", async () => {
    h.proprio = { data: { obra_principal_id: "o9", tipo_catalogo: "acessos", localizacao_estado: "provisoria" }, error: null };
    h.principal = { data: { id: "o9", nome: "Obra Principal" }, error: null };
    expect(await getHomeAcessos("a1")).toEqual({ ...VAZIO, principal: { id: "o9", nome: "Obra Principal" }, provisoria: true });
  });

  it("acesso com principal e localização confirmada: provisoria falso", async () => {
    h.proprio = { data: { obra_principal_id: "o9", tipo_catalogo: "acessos", localizacao_estado: "confirmada" }, error: null };
    h.principal = { data: { id: "o9", nome: "Obra Principal" }, error: null };
    expect((await getHomeAcessos("a1")).provisoria).toBe(false);
  });

  it("acesso do pacote: rótulo, código e os OUTROS acessos do pacote (sem ele mesmo), com km e estado", async () => {
    h.proprio = {
      data: { obra_principal_id: null, tipo_catalogo: "acessos", trecho_homogeneo_id: "th1", localizacao_estado: "provisoria", trecho_homogeneo: { codigo: "TH20" } },
      error: null,
    };
    h.acessos = {
      data: [
        { id: "p1", nome: "Acesso Leste", localizacao_estado: "provisoria", obra_faixa: [{ ordem: 1, rodovia: "BA-001", km_inicial: 0.5, km_final: 0.9 }] },
        { id: "a1", nome: "Este mesmo", localizacao_estado: "provisoria", obra_faixa: [] },
        { id: "p3", nome: "Acesso Oeste", localizacao_estado: "confirmada", obra_faixa: [] },
      ],
      error: null,
    };
    const r = await getHomeAcessos("a1");
    expect(r).toEqual({
      acessos: [],
      principal: null,
      provisoria: true,
      pacote: {
        rotulo: "Acessos do TH20",
        codigo: "TH20",
        irmaos: [
          { id: "p1", nome: "Acesso Leste", km: "BA-001 km 0,50–0,90", provisoria: true },
          { id: "p3", nome: "Acesso Oeste", km: null, provisoria: false },
        ],
      },
    });
    expect(h.filtros).toContainEqual(["trecho_homogeneo_id", "th1"]);
    expect(h.filtros).toContainEqual(["tipo_catalogo", "acessos"]);
  });

  it("TH vindo como array no embed; confirmado: provisoria falso", async () => {
    h.proprio = {
      data: { obra_principal_id: null, tipo_catalogo: "acessos", trecho_homogeneo_id: "th1", localizacao_estado: "confirmada", trecho_homogeneo: [{ codigo: "TH21" }] },
      error: null,
    };
    const r = await getHomeAcessos("a1");
    expect(r.pacote).toEqual({ rotulo: "Acessos do TH21", codigo: "TH21", irmaos: [] });
    expect(r.provisoria).toBe(false);
  });

  it("acesso sem principal e sem trecho (ou sem código do trecho): sem pacote", async () => {
    h.proprio = { data: { obra_principal_id: null, tipo_catalogo: "acessos", trecho_homogeneo_id: null, localizacao_estado: "provisoria" }, error: null };
    expect((await getHomeAcessos("a1")).pacote).toBeNull();
    h.proprio = { data: { obra_principal_id: null, tipo_catalogo: "acessos", trecho_homogeneo_id: "th1", trecho_homogeneo: null }, error: null };
    expect((await getHomeAcessos("a1")).pacote).toBeNull();
  });

  it("obra principal: cada acesso traz a sinalização de provisório", async () => {
    h.acessos = {
      data: [
        { id: "a1", nome: "A", localizacao_estado: "provisoria", obra_faixa: [] },
        { id: "a2", nome: "B", localizacao_estado: "confirmada", obra_faixa: [] },
        { id: "a3", nome: "C", obra_faixa: [] },
      ],
      error: null,
    };
    expect((await getHomeAcessos("o1")).acessos.map((a) => [a.id, a.provisoria])).toEqual([["a1", true], ["a2", false], ["a3", false]]);
  });

  it("erro na leitura do pacote: estado vazio, sem lançar", async () => {
    h.proprio = { data: { obra_principal_id: null, tipo_catalogo: "acessos", trecho_homogeneo_id: "th1", trecho_homogeneo: { codigo: "TH20" } }, error: null };
    h.acessos = { data: null, error: { code: "XX000", message: "boom" } };
    expect(await getHomeAcessos("a1")).toEqual(VAZIO);
  });
});
