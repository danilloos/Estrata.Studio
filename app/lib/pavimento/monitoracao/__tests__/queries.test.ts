import { describe, it, expect, vi, beforeEach } from "vitest";

type Res = { data: unknown; error: unknown };
const h = vi.hoisted(() => ({
  /** Resposta por tabela ou visão; `paginas` vale para leituras com `range`, na ordem das chamadas. */
  respostas: {} as Record<string, { data: unknown; error: unknown }>,
  paginas: {} as Record<string, { data: unknown; error: unknown }[]>,
  ops: [] as { tabela: string; op: string; args: unknown[] }[],
  rpc: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: h.rpc,
    from: (tabela: string) => {
      const c: Record<string, unknown> = {};
      const registra = (op: string) => (...args: unknown[]) => {
        h.ops.push({ tabela, op, args });
        return c;
      };
      for (const op of ["select", "eq", "order", "insert", "update", "neq"]) c[op] = registra(op);
      const resposta = (): Res => h.respostas[tabela] ?? { data: [], error: null };
      c.range = (de: number, ate: number) => {
        h.ops.push({ tabela, op: "range", args: [de, ate] });
        const fila = h.paginas[tabela];
        return Promise.resolve(fila ? (fila.shift() ?? { data: [], error: null }) : resposta());
      };
      c.maybeSingle = () => Promise.resolve(resposta());
      c.single = () => Promise.resolve(resposta());
      c.then = (ok: (r: Res) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resposta()).then(ok, ko);
      return c;
    },
  }),
}));

import {
  cancelarCarga,
  criarCampanha,
  getCampanha,
  getCarga,
  getResumo,
  listCampanhas,
  listCargas,
  listLeituras,
  listLimites,
  salvarLimite,
} from "../queries";

const CAMPANHA = "00000000-0000-0000-0000-0000000000c1";
const PROJETO = "00000000-0000-0000-0000-0000000000a1";
const FALHA = { code: "XX000", message: "texto cru do banco" };
const FILTRO = { parametro: "IRI", rodovia: "BR-999", uf: "BA", sentido: "crescente", pista: "marginal", faixa: "1" } as const;

const eqs = (tabela: string) => h.ops.filter((o) => o.tabela === tabela && o.op === "eq").map((o) => o.args);

beforeEach(() => {
  h.respostas = {};
  h.paginas = {};
  h.ops = [];
  h.rpc.mockReset();
});

describe("listLeituras", () => {
  it("lê da visão, filtra por campanha e pelos seis campos (com a pista), sem filtrar situação quando ela não vem", async () => {
    h.paginas.vw_leitura_pavimento = [{ data: [{ id: "l1" }], error: null }];
    const r = await listLeituras(CAMPANHA, FILTRO);
    expect(r).toEqual([{ id: "l1" }]);
    expect(eqs("vw_leitura_pavimento")).toEqual(
      expect.arrayContaining([
        ["campanha_id", CAMPANHA],
        ["parametro", "IRI"],
        ["rodovia", "BR-999"],
        ["uf", "BA"],
        ["sentido", "crescente"],
        ["pista", "marginal"],
        ["faixa", "1"],
      ])
    );
    expect(eqs("vw_leitura_pavimento").some(([c]) => c === "situacao")).toBe(false);
  });

  it("filtra a situação quando ela vem", async () => {
    h.paginas.vw_leitura_pavimento = [{ data: [], error: null }];
    await listLeituras(CAMPANHA, { ...FILTRO, situacao: "nao_atende" });
    expect(eqs("vw_leitura_pavimento")).toContainEqual(["situacao", "nao_atende"]);
  });

  it("ordem estável que termina na chave única e leitura paginada além do teto de uma página", async () => {
    const pagina = Array.from({ length: 500 }, (_, i) => ({ id: `a${i}` }));
    h.paginas.vw_leitura_pavimento = [
      { data: pagina, error: null },
      { data: [{ id: "ultima" }], error: null },
      { data: [], error: null },
    ];
    const r = await listLeituras(CAMPANHA, FILTRO);
    expect(r).toHaveLength(501);
    const ordem = h.ops.filter((o) => o.op === "order").map((o) => o.args[0]);
    expect(ordem.at(-1)).toBe("id");
    expect(h.ops.filter((o) => o.op === "range").map((o) => o.args)).toEqual([
      [0, 499],
      [500, 999],
      [501, 1000],
    ]);
  });

  it("erro de leitura lança, não devolve lista vazia", async () => {
    h.paginas.vw_leitura_pavimento = [{ data: null, error: FALHA }];
    await expect(listLeituras(CAMPANHA, FILTRO)).rejects.toThrow();
  });
});

describe("getResumo", () => {
  it("lê o resumo da campanha", async () => {
    h.paginas.vw_campanha_pavimento_resumo = [{ data: [{ parametro: "IRI" }], error: null }];
    expect(await getResumo(CAMPANHA)).toEqual([{ parametro: "IRI" }]);
    expect(eqs("vw_campanha_pavimento_resumo")).toContainEqual(["campanha_id", CAMPANHA]);
    expect(h.ops.filter((o) => o.op === "order").map((o) => o.args[0]).at(-1)).toBe("faixa");
  });

  it("erro de leitura lança, não devolve lista vazia", async () => {
    h.paginas.vw_campanha_pavimento_resumo = [{ data: null, error: FALHA }];
    await expect(getResumo(CAMPANHA)).rejects.toThrow();
  });
});

describe("listas simples", () => {
  it("listCampanhas filtra pela concessão e lança no erro", async () => {
    h.respostas.campanha_pavimento = { data: [{ id: CAMPANHA }], error: null };
    expect(await listCampanhas(PROJETO)).toEqual([{ id: CAMPANHA }]);
    expect(eqs("campanha_pavimento")).toEqual([["projeto_id", PROJETO]]);
    h.respostas.campanha_pavimento = { data: null, error: FALHA };
    await expect(listCampanhas(PROJETO)).rejects.toThrow();
  });

  it("listLimites filtra pela concessão e lança no erro", async () => {
    h.respostas.limite_pavimento = { data: [{ id: "x" }], error: null };
    expect(await listLimites(PROJETO)).toEqual([{ id: "x" }]);
    expect(eqs("limite_pavimento")).toEqual([["projeto_id", PROJETO]]);
    h.respostas.limite_pavimento = { data: null, error: FALHA };
    await expect(listLimites(PROJETO)).rejects.toThrow();
  });

  it("getCampanha devolve null quando não existe e lança no erro", async () => {
    h.respostas.campanha_pavimento = { data: null, error: null };
    expect(await getCampanha(CAMPANHA)).toBeNull();
    h.respostas.campanha_pavimento = { data: { id: CAMPANHA, projeto_id: PROJETO }, error: null };
    expect(await getCampanha(CAMPANHA)).toMatchObject({ projeto_id: PROJETO });
    h.respostas.campanha_pavimento = { data: null, error: FALHA };
    await expect(getCampanha(CAMPANHA)).rejects.toThrow();
  });

  it("listCargas filtra pela campanha, traz as canceladas e lança no erro", async () => {
    h.respostas.carga_pavimento = { data: [{ id: "k1" }, { id: "k2", cancelado_em: "2027-01-02T10:00:00Z" }], error: null };
    expect(await listCargas(CAMPANHA)).toHaveLength(2);
    expect(eqs("carga_pavimento")).toEqual([["campanha_id", CAMPANHA]]);
    expect(h.ops.filter((o) => o.op === "order").map((o) => o.args[0])).toEqual(["criado_em", "id"]);
    h.respostas.carga_pavimento = { data: null, error: FALHA };
    await expect(listCargas(CAMPANHA)).rejects.toThrow();
  });

  it("getCarga devolve a concessão da carga e lança no erro", async () => {
    h.respostas.carga_pavimento = { data: { id: "k1", projeto_id: PROJETO }, error: null };
    expect(await getCarga("k1")).toMatchObject({ projeto_id: PROJETO });
    h.respostas.carga_pavimento = { data: null, error: FALHA };
    await expect(getCarga("k1")).rejects.toThrow();
  });
});

describe("escritas", () => {
  it("criarCampanha grava com tenant e concessão e traduz nome repetido", async () => {
    h.respostas.campanha_pavimento = { data: { id: CAMPANHA }, error: null };
    expect(await criarCampanha(PROJETO, { nome: "Campanha 1" })).toEqual({ ok: true, id: CAMPANHA });
    const ins = h.ops.find((o) => o.op === "insert");
    expect(ins?.args[0]).toMatchObject({ tenant_id: "t1", projeto_id: PROJETO, nome: "Campanha 1", criado_por: "u1" });

    h.respostas.campanha_pavimento = { data: null, error: { code: "23505", message: "duplicate key" } };
    const r = await criarCampanha(PROJETO, { nome: "Campanha 1" });
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.error).toMatch(/já existe/i);
  });

  it("salvarLimite traduz sobreposição de vigência (23P01) e erro inesperado sem texto cru", async () => {
    const limite = {
      parametro: "IRI",
      pista: "principal",
      base_m: 200,
      valor: 3,
      sentido_limite: "maximo",
      papel: "contratual",
      vig_ini: "2026-01-01",
    } as const;
    h.respostas.limite_pavimento = { data: null, error: { code: "23P01", message: "conflicting key value violates exclusion constraint" } };
    const a = await salvarLimite(PROJETO, limite);
    expect(a.ok).toBe(false);
    if (!a.ok) expect(a.error).toMatch(/vig/i);
    h.respostas.limite_pavimento = { data: null, error: FALHA };
    const b = await salvarLimite(PROJETO, limite);
    if (!b.ok) expect(b.error).not.toMatch(/texto cru/);
    h.respostas.limite_pavimento = { data: { id: "x" }, error: null };
    expect(await salvarLimite(PROJETO, limite)).toMatchObject({ ok: true });
  });

  it("cancelarCarga chama a função do banco e traduz 23505 (já cancelada) e 42501", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await cancelarCarga("k1", "Arquivo errado")).toEqual({ ok: true });
    expect(h.rpc).toHaveBeenCalledWith("cancelar_carga_pavimento", { p_carga: "k1", p_motivo: "Arquivo errado" });
    h.rpc.mockResolvedValueOnce({ data: null, error: { code: "23505", message: "Esta carga já foi cancelada." } });
    expect(await cancelarCarga("k1", "x")).toMatchObject({ ok: false });
    h.rpc.mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "texto cru do banco" } });
    const r = await cancelarCarga("k1", "x");
    if (!r.ok) expect(r.error).not.toMatch(/texto cru/);
  });

  it("cancelarCarga de carga que não existe mais (P0002) manda atualizar a página", async () => {
    h.rpc.mockResolvedValueOnce({ data: null, error: { code: "P0002", message: "Carga não encontrada." } });
    expect(await cancelarCarga("k1", "x")).toEqual({ ok: false, error: "Esta carga não existe mais. Atualize a página." });
  });
});
