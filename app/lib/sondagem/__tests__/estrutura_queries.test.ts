import { beforeEach, describe, expect, it, vi } from "vitest";

type Linha = Record<string, unknown>;
const h = vi.hoisted(() => ({ tabelas: {} as Record<string, Linha[]>, erros: {} as Record<string, boolean>, lidos: [] as string[], filtros: [] as unknown[][] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (tabela: string) => {
      let ids: string[] | null = null;
      const c: Record<string, unknown> = {};
      for (const op of ["select", "eq", "not", "order"]) {
        c[op] = (...a: unknown[]) => {
          h.filtros.push([tabela, op, ...a]);
          return c;
        };
      }
      c.in = (col: string, v: string[]) => {
        if (col === "sondagem_id") ids = v;
        return c;
      };
      c.range = async (de: number, ate: number) => {
        if (h.erros[tabela]) return { data: null, error: { message: "boom" } };
        if (ids && de === 0) h.lidos.push(...ids);
        const linhas = (h.tabelas[tabela] ?? []).filter((l) => !ids || ids.includes(l.sondagem_id as string));
        return { data: linhas.slice(de, ate + 1), error: null };
      };
      return c;
    },
  }),
}));

import { carregarEstruturaPerfil } from "../estrutura_queries";

const furo = (id: string, km: number, over: Linha = {}): Linha => ({
  id, codigo: `PV-${id}`, tipo: "pavimento", status: "conferida", rodovia: "BR-999/BA", km: String(km), lado: "LD", pav_pista: "principal",
  pav_tipo_pista: "dupla", pav_faixa: "faixa_1", pav_sentido: "crescente", criado_em: "2026-01-01T00:00:00Z", ...over,
});
const camada = (sondagem_id: string, de: number, ate: number, funcao: string | null = "base"): Linha => ({
  id: `${sondagem_id}-${de}`, sondagem_id, prof_de_m: String(de), prof_ate_m: String(ate), funcao_pavimento: funcao, material_pavimento: null, material_pavimento_cod: "brita_graduada",
});
const ler = () => carregarEstruturaPerfil("p1", { rodovia: "BR-999", uf: "BA" }, 10, 20);

beforeEach(() => {
  h.tabelas = {};
  h.erros = {};
  h.lidos = [];
  h.filtros = [];
});

describe("carregarEstruturaPerfil", () => {
  it("monta a estrutura com a espessura em cm e lê as camadas só dos pontos que contam", async () => {
    h.tabelas.sondagem = [furo("longe", 1), furo("a", 5), furo("b", 12), furo("c", 25), furo("outra", 12, { rodovia: "BR-111/BA" })];
    h.tabelas.sondagem_camada = ["longe", "a", "b", "c", "outra"].map((s) => camada(s, 0, 0.15));
    const r = await ler();
    if (!r.ok) throw new Error("leitura");
    expect(r.dados.grupos).toHaveLength(1);
    expect(r.dados.grupos[0].pontos.map((p) => p.id)).toEqual(["b"]);
    expect(r.dados.grupos[0].pontos[0].espessuraTotalCm).toBe(15);
    expect(r.dados.grupos[0].intervalos.map((i) => [i.deKm, i.ateKm])).toEqual([[10, 12], [12, 20]]);
    expect(r.dados.codigos).toMatchObject({ b: "PV-b" });
    expect([...h.lidos].sort()).toEqual(["a", "b", "c"]);
    expect(h.filtros).toContainEqual(["sondagem", "eq", "projeto_id", "p1"]);
  });

  it("vizinha sem função da camada é pulada: vale a seguinte", async () => {
    h.tabelas.sondagem = [furo("a", 3), furo("ruim", 8), furo("b", 12)];
    h.tabelas.sondagem_camada = [camada("a", 0, 0.1), camada("ruim", 0, 0.1, null), camada("b", 0, 0.1)];
    const r = await ler();
    if (!r.ok) throw new Error("leitura");
    expect(r.dados.grupos[0].intervalos.map((i) => [i.deKm, i.ateKm])).toEqual([[10, 12]]);
    expect(r.dados.semFuncao, "Fora do intervalo não vira aviso.").toEqual([]);
  });

  it("ponto do intervalo sem função, sem camada ou sem o estado na rodovia fica de fora e é listado", async () => {
    h.tabelas.sondagem = [furo("x", 11), furo("y", 12), furo("z", 13, { rodovia: "br-999" }), furo("w", 40, { rodovia: "BR-999" })];
    h.tabelas.sondagem_camada = [camada("x", 0, 0.1), camada("x", 0.1, 0.2, null)];
    expect(await ler()).toEqual({ ok: true, dados: { grupos: [], codigos: expect.anything(), semFuncao: ["PV-x", "PV-y"], semEstado: ["PV-z"] } });
  });

  it("eixo gravado já com o estado (BR-999/BA) lê os mesmos furos", async () => {
    h.tabelas.sondagem = [furo("a", 12), furo("z", 13, { rodovia: "BR-999" })];
    h.tabelas.sondagem_camada = [camada("a", 0, 0.1)];
    const r = await carregarEstruturaPerfil("p1", { rodovia: "BR-999/BA", uf: "BA" }, 10, 20);
    if (!r.ok) throw new Error("leitura");
    expect(r.dados.grupos[0].pontos.map((p) => p.id)).toEqual(["a"]);
    expect(r.dados.semEstado).toEqual(["PV-z"]);
  });

  it.each(["sondagem", "sondagem_camada"])("falha ao ler %s nunca vira faixa vazia", async (tabela) => {
    h.tabelas.sondagem = [furo("a", 12)];
    h.erros[tabela] = true;
    expect(await ler()).toEqual({ ok: false });
  });
});
