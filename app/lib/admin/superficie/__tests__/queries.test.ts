import { describe, it, expect, vi, beforeEach } from "vitest";

type Resposta = { data: unknown; error: unknown };
const m = vi.hoisted(() => ({
  tabelas: {} as Record<string, Resposta>,
  rpc: vi.fn(),
  chamadas: [] as { tabela: string; passos: [string, unknown[]][] }[],
}));

/** Cliente falso: cada tabela devolve a resposta pronta, não importa a cadeia de filtros. */
function cadeia(tabela: string) {
  const reg = { tabela, passos: [] as [string, unknown[]][] };
  m.chamadas.push(reg);
  const c: Record<string, unknown> = {};
  for (const f of ["select", "eq", "in", "order", "limit"]) {
    c[f] = (...a: unknown[]) => {
      reg.passos.push([f, a]);
      return c;
    };
  }
  c.maybeSingle = () => Promise.resolve(m.tabelas[tabela]);
  c.then = (ok: (r: Resposta) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(m.tabelas[tabela]).then(ok, ko);
  return c;
}
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ from: (t: string) => cadeia(t), rpc: m.rpc }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

import { lerPainelSuperficies } from "../queries";

const P = "11111111-1111-1111-1111-111111111111";
const T = "22222222-2222-2222-2222-222222222222";
const S1 = "33333333-3333-3333-3333-333333333333";
const U = "44444444-4444-4444-4444-444444444444";

const superficie = {
  id: S1, tipo: "primitivo", nome: "Terreno primitivo", versao: 1, estado: "publicada", srid: 31984,
  datum_vertical: "Altitude de teste", dt_levantamento: "2026-01-10", anulada_em: null, criado_em: "2026-02-01T12:00:00Z",
};
const arquivo = (o: Record<string, unknown>) => ({
  id: "a", superficie_id: S1, nome: "t.xml", dt_levantamento: "2026-01-10", fase: "completo", pontos_esperados: 1000, pontos_gravados: 1000,
  blocos_gravados: 4, criado_por: U, criado_em: "2026-02-01T12:00:00Z", concluido_em: "2026-02-01T13:00:00Z",
  objeto_conferido_em: "2026-02-01T12:30:00Z", ...o,
});

beforeEach(() => {
  m.chamadas.length = 0;
  m.rpc.mockReset();
  m.rpc.mockResolvedValue({ data: { bytes_blocos: 2000, bytes_blocos_em_carga: 500, arquivos_completos: 1, arquivos_em_carga: 1 }, error: null });
  m.tabelas = {
    superficie: { data: [superficie], error: null },
    superficie_arquivo: {
      data: [arquivo({ id: "a1" }), arquivo({ id: "a2", fase: "ladrilhos", pontos_gravados: 400, concluido_em: null, objeto_conferido_em: null })],
      error: null,
    },
    superficie_limite: { data: { max_pontos_arquivo: 10, max_pontos_cliente: 100000 }, error: null },
    app_user: { data: [{ id: U, nome: "Ana Teste" }], error: null },
  };
});

describe("lerPainelSuperficies", () => {
  it("monta superfícies, arquivos, nome de quem abriu, bytes e uso do teto", async () => {
    const r = await lerPainelSuperficies(P, T);
    expect(r.superficies).toHaveLength(1);
    const s = r.superficies[0];
    expect(s).toMatchObject({
      id: S1, tipo: "primitivo", estado: "publicada", anulada: false, fuso: "24 S", datumVertical: "Altitude de teste",
      arquivosCompletos: 1, arquivosEmCarga: 1, pontosGravados: 1400, bytesBlocos: 2500,
    });
    expect(s.arquivos.map((a) => a.id)).toEqual(["a1", "a2"]);
    expect(s.arquivos[0]).toMatchObject({ abertoPor: "Ana Teste", fase: "completo", pontosEsperados: 1000, objetoConferidoEm: "2026-02-01T12:30:00Z" });
    expect(s.arquivos[1]).toMatchObject({ fase: "ladrilhos", objetoConferidoEm: null });
    expect(r.cliente).toEqual({ pontosEsperados: 2000, pontosGravados: 1400, tetoCliente: 100000, tetoArquivo: 10, padrao: false });
    expect(m.rpc).toHaveBeenCalledWith("superficie_resumo", { p_superficie: S1 });
  });

  it("sem linha de teto vale o padrão do banco", async () => {
    m.tabelas.superficie_limite = { data: null, error: null };
    const r = await lerPainelSuperficies(P, T);
    expect(r.cliente).toMatchObject({ tetoArquivo: 5_000_000, tetoCliente: 150_000_000, padrao: true });
  });

  it("sem superfície: lista vazia e nenhuma chamada de resumo", async () => {
    m.tabelas.superficie = { data: [], error: null };
    m.tabelas.superficie_arquivo = { data: [], error: null };
    const r = await lerPainelSuperficies(P, T);
    expect(r.superficies).toEqual([]);
    expect(r.cliente.pontosGravados).toBe(0);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("usuário sem nome cadastrado fica nulo", async () => {
    m.tabelas.app_user = { data: [], error: null };
    const r = await lerPainelSuperficies(P, T);
    expect(r.superficies[0].arquivos[0].abertoPor).toBeNull();
  });

  it("superfície anulada (se o banco entregar) é marcada", async () => {
    m.tabelas.superficie = { data: [{ ...superficie, anulada_em: "2026-03-01T00:00:00Z" }], error: null };
    const r = await lerPainelSuperficies(P, T);
    expect(r.superficies[0].anulada).toBe(true);
  });

  it("filtra a superfície e os arquivos pela concessão e o teto pelo cliente", async () => {
    await lerPainelSuperficies(P, T);
    const eqs = (t: string) => m.chamadas.filter((c) => c.tabela === t).flatMap((c) => c.passos.filter(([f]) => f === "eq").map(([, a]) => a));
    expect(eqs("superficie")).toContainEqual(["projeto_id", P]);
    expect(eqs("superficie_arquivo")).toContainEqual(["projeto_id", P]);
    expect(eqs("superficie_limite")).toContainEqual(["tenant_id", T]);
  });

  it.each(["superficie", "superficie_arquivo", "superficie_limite"])("erro de leitura em %s lança", async (tabela) => {
    m.tabelas[tabela] = { data: null, error: { code: "XX000", message: "falhou" } };
    await expect(lerPainelSuperficies(P, T)).rejects.toThrow();
  });

  it("erro no resumo lança", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    await expect(lerPainelSuperficies(P, T)).rejects.toThrow();
  });
});
