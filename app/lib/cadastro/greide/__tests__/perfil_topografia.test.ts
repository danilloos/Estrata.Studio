import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("server-only", () => ({}));
const h = vi.hoisted(() => ({ linhas: {} as Record<string, unknown>, erro: {} as Record<string, unknown>, fontes: [] as string[] }));

/** Cadeia do supabase-js: guarda a fonte pedida em `.eq("fonte", x)` e devolve as linhas dela. */
function cadeia(tabela: string) {
  let fonte = "";
  const c: Record<string, unknown> = {};
  for (const m of ["select", "is", "order"]) c[m] = () => c;
  c.eq = (col: string, v: string) => {
    if (col === "fonte") {
      fonte = v;
      h.fontes.push(v);
    }
    return c;
  };
  c.then = (ok: (v: unknown) => unknown) =>
    Promise.resolve(
      tabela === "eixo_perfil"
        ? { data: h.erro[fonte] ? null : (h.linhas[fonte] ?? []), error: h.erro[fonte] ?? null }
        : { data: [], error: null }
    ).then(ok);
  return c;
}
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ from: cadeia, rpc: async () => ({ data: [], error: null }) }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn() } }));

import { carregarDadosTrecho } from "../queries";
import { FONTES_TERRENO } from "../schema";

const EIXO = "44444444-4444-4444-4444-444444444444";

beforeEach(() => {
  h.linhas = {};
  h.erro = {};
  h.fontes = [];
});

describe("carregarDadosTrecho: terreno de duas fontes", () => {
  it("a constante lista as duas fontes, marcos primeiro", () => {
    expect([...FONTES_TERRENO]).toEqual(["malha_cota", "topografia"]);
  });

  it("devolve marcos e topografia separados e pede cada fonte uma vez", async () => {
    h.linhas.malha_cota = [{ km: 20, cota_m: 100, desatualizado: false }];
    h.linhas.topografia = [
      { km: 20.02, cota_m: 100.4, desatualizado: false },
      { km: 20.04, cota_m: 100.9, desatualizado: false },
    ];
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(r.ok && r.dados.terreno).toEqual([{ km: 20, cota: 100 }]);
    expect(r.ok && r.dados.topografia).toEqual([
      { km: 20.02, cota: 100.4 },
      { km: 20.04, cota: 100.9 },
    ]);
    expect(r.ok && r.dados.topografiaDesatualizados).toBe(0);
    expect([...h.fontes].sort()).toEqual(["malha_cota", "topografia"]);
  });

  it("linhas desatualizadas da topografia ficam fora da linha e são contadas", async () => {
    h.linhas.topografia = [
      { km: 20.02, cota_m: 100.4, desatualizado: false },
      { km: 20.04, cota_m: 100.9, desatualizado: true },
      { km: 20.06, cota_m: 101.1, desatualizado: true },
    ];
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(r.ok && r.dados.topografia).toEqual([{ km: 20.02, cota: 100.4 }]);
    expect(r.ok && r.dados.topografiaDesatualizados).toBe(2);
  });

  it("sem topografia: lista vazia e nenhum desatualizado", async () => {
    h.linhas.malha_cota = [{ km: 20, cota_m: 100, desatualizado: false }];
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(r.ok && r.dados.topografia).toEqual([]);
    expect(r.ok && r.dados.topografiaDesatualizados).toBe(0);
  });

  it("devolve o datum vertical gravado nos pontos de topografia mostrados, sem repetir nem trazer vazio", async () => {
    h.linhas.topografia = [
      { km: 20.02, cota_m: 100.4, desatualizado: false, datum_vertical: "elipsoidal" },
      { km: 20.04, cota_m: 100.9, desatualizado: false, datum_vertical: "elipsoidal" },
      { km: 20.06, cota_m: 101.1, desatualizado: false, datum_vertical: null },
      { km: 20.08, cota_m: 101.3, desatualizado: true, datum_vertical: "ortométrica" },
    ];
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(r.ok && r.dados.datumsTopografia).toEqual(["elipsoidal"]);
  });

  it("sem topografia: nenhum datum", async () => {
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(r.ok && r.dados.datumsTopografia).toEqual([]);
  });

  it("a leitura da topografia falha: o trecho abre só com os marcos", async () => {
    h.linhas.malha_cota = [{ km: 20, cota_m: 100, desatualizado: false }];
    h.erro.topografia = { code: "42501", message: "x" };
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(r.ok).toBe(true);
    expect(r.ok && r.dados.terreno).toEqual([{ km: 20, cota: 100 }]);
    expect(r.ok && r.dados.topografia).toEqual([]);
  });

  it("a leitura dos marcos falha: o trecho não abre", async () => {
    h.erro.malha_cota = { code: "42501", message: "x" };
    const r = await carregarDadosTrecho(EIXO, "999BBA0010");
    expect(r.ok).toBe(false);
  });
});
