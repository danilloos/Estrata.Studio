import { describe, it, expect, vi, beforeEach } from "vitest";

interface Estado {
  tabela: string;
  op: "select" | "upsert" | "update";
  payload?: unknown;
  opts?: unknown;
  filtros: Record<string, unknown>;
  range?: [number, number];
}
const m = vi.hoisted(() => ({
  CAP: 3, // o "Data API" devolve no máximo 3 linhas por requisição
  marcos: [] as Record<string, unknown>[],
  cotas: [] as Record<string, unknown>[],
  rpcResult: { data: 0 as unknown, error: null as unknown },
  marcoEstados: [] as Estado[],
  upserts: [] as { payload: unknown[]; opts: unknown }[],
  rpcCalls: [] as { fn: string; args: unknown }[],
  falhaUpsertNoLote: -1,
  chamadasUpsert: 0,
  paginasMarcos: 0,
}));

function pagina(linhas: Record<string, unknown>[], r?: [number, number]) {
  const [de, ate] = r ?? [0, linhas.length - 1];
  return linhas.slice(de, Math.min(ate + 1, de + m.CAP));
}

function builder(tabela: string) {
  const s: Estado = { tabela, op: "select", filtros: {} };
  const b: Record<string, unknown> = {};
  b.select = () => b;
  b.upsert = (p: unknown[], o: unknown) => ((s.op = "upsert"), (s.payload = p), (s.opts = o), b);
  b.update = (p: unknown) => ((s.op = "update"), (s.payload = p), b);
  for (const f of ["eq", "is", "not", "or", "order"]) b[f] = (...a: unknown[]) => ((s.filtros[f + ":" + a[0]] = a[1]), b);
  b.range = (de: number, ate: number) => ((s.range = [de, ate]), b);
  b.then = (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(resolver(s)).then(ok, ko);
  return b;
}

function resolver(s: Estado): { data: unknown; error: unknown } {
  if (s.tabela === "malha_marco") {
    m.paginasMarcos++;
    m.marcoEstados.push(s);
    return { data: pagina(m.marcos, s.range), error: null };
  }
  if (s.tabela === "malha_cota") {
    if (s.op === "upsert") {
      m.chamadasUpsert++;
      if (m.chamadasUpsert === m.falhaUpsertNoLote) return { data: null, error: { message: "x" } };
      m.upserts.push({ payload: s.payload as unknown[], opts: s.opts });
      return { data: null, error: null };
    }
    const fonte = s.filtros["eq:fonte"];
    const todas = fonte ? m.cotas.filter((c) => c.fonte === fonte) : m.cotas;
    return { data: pagina(todas, s.range), error: null };
  }
  throw new Error("tabela inesperada " + s.tabela);
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      from: builder,
      rpc: (fn: string, args: unknown) => {
        m.rpcCalls.push({ fn, args });
        return Promise.resolve(m.rpcResult);
      },
    }),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

import { analisarCota, importarCota, recalcularCotas } from "../cota_malha";

const P = "33333333-3333-3333-3333-333333333333";
const T = "11111111-1111-1111-1111-111111111111";
const enc = (s: string) => new TextEncoder().encode(s);
const marco = (id: string, km: number, extra: Record<string, unknown> = {}) => ({
  id,
  rodovia: "BR-116/BA",
  km: km.toFixed(3),
  rodovia_coincidente: null,
  km_coincidente: null,
  ...extra,
});

beforeEach(() => {
  m.marcos = [marco("m1", 1), marco("m2", 2), marco("m3", 3), marco("m4", 4), marco("m5", 5, { rodovia_coincidente: "BR-324/BA", km_coincidente: "9.500" })];
  m.cotas = [{ malha_marco_id: "m2", fonte: "mdt_anadem" }];
  m.rpcResult = { data: 0, error: null };
  m.marcoEstados.length = 0;
  m.upserts.length = 0;
  m.rpcCalls.length = 0;
  m.falhaUpsertNoLote = -1;
  m.chamadasUpsert = 0;
  m.paginasMarcos = 0;
});

describe("analisarCota", () => {
  it("conta inserir / atualizar / sem marco e casa o segundo endereço do marco coincidente", async () => {
    const csv = "rodovia;km;cota\nBR-116/BA;1;10,5\nBR-116/BA;2;20\nBR-324/BA;9,5;30\nBR-116/BA;77;40\n";
    const r = await analisarCota(P, "mdt_anadem", enc(csv));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.relatorio).toMatchObject({ linhas: 4, inserir: 2, atualizar: 1, semMarco: 1, errosTotal: 0 });
    expect(r.relatorio.semMarcoAmostra).toEqual(["BR-116/BA km 77.000"]);
    expect(m.paginasMarcos).toBeGreaterThan(2); // paginou apesar do teto de 3 linhas
    expect(m.upserts).toHaveLength(0); // análise não grava
  });

  it("os dois endereços do mesmo marco coincidente na mesma planilha é erro", async () => {
    const csv = "rodovia;km;cota\nBR-116/BA;5;10\nBR-324/BA;9,5;11\n";
    const r = await analisarCota(P, "mdt_anadem", enc(csv));
    expect(r.ok && r.relatorio.errosTotal).toBe(1);
  });

  it("sem marco só avisa: amostra limitada a 20, contagem completa", async () => {
    const linhas = Array.from({ length: 30 }, (_, i) => `BR-999/BA;${i};10`).join("\n");
    const r = await analisarCota(P, "mdt_anadem", enc("rodovia;km;cota\n" + linhas));
    expect(r.ok && r.relatorio.semMarco).toBe(30);
    expect(r.ok && r.relatorio.semMarcoAmostra).toHaveLength(20);
    expect(r.ok && r.relatorio.errosTotal).toBe(0);
  });

  it("arquivo acima de 10 MB é recusado", async () => {
    const r = await analisarCota(P, "mdt_anadem", new Uint8Array(10 * 1024 * 1024 + 1));
    expect(r.ok).toBe(false);
  });
});

describe("importarCota", () => {
  it("faz upsert por (malha_marco_id, fonte) em lotes e devolve os totais", async () => {
    const csv = "rodovia;km;cota\nBR-116/BA;1;10,5\nBR-116/BA;2;20\n";
    const r = await importarCota(P, T, "topografia_projeto", "Projeto X rev.2", enc(csv));
    expect(r.ok).toBe(true);
    expect(m.upserts).toHaveLength(1);
    expect(m.upserts[0].opts).toEqual({ onConflict: "malha_marco_id,fonte" });
    expect(m.upserts[0].payload).toEqual([
      { malha_marco_id: "m1", cota_m: 10.5, tenant_id: T, projeto_id: P, fonte: "topografia_projeto", fonte_ref: "Projeto X rev.2" },
      { malha_marco_id: "m2", cota_m: 20, tenant_id: T, projeto_id: P, fonte: "topografia_projeto", fonte_ref: "Projeto X rev.2" },
    ]);
    expect(r.ok && r.resultado.gravados).toBe(2);
  });

  it("arquivo com erro não grava nada", async () => {
    const r = await importarCota(P, T, "mdt_anadem", null, enc("rodovia;km;cota\nBR-116/BA;1;99999\n"));
    expect(r.ok).toBe(false);
    expect(m.upserts).toHaveLength(0);
  });

  it("falha num lote devolve erro dizendo que reenviar é seguro", async () => {
    m.falhaUpsertNoLote = 1;
    const r = await importarCota(P, T, "mdt_anadem", null, enc("rodovia;km;cota\nBR-116/BA;1;10\n"));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/idempotente/);
  });

  it("recalcula as cotas de boca com UMA chamada da função SQL depois de gravar", async () => {
    m.rpcResult = { data: 7, error: null };
    const r = await importarCota(P, T, "mdt_anadem", null, enc("rodovia;km;cota\nBR-116/BA;1;10,5\n"));
    expect(r.ok && r.resultado.furosAtualizados).toBe(7);
    expect(r.ok && r.resultado.avisoRecalculo).toBeNull();
    expect(m.rpcCalls).toEqual([{ fn: "sondagem_recalcular_cotas", args: { p_projeto: P } }]);
  });

  it("erro na função: importação vale, mas o resultado traz aviso explícito de que os furos NÃO foram recalculados", async () => {
    m.rpcResult = { data: null, error: { message: "boom" } };
    const r = await importarCota(P, T, "mdt_anadem", null, enc("rodovia;km;cota\nBR-116/BA;1;10,5\n"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.resultado.gravados).toBe(1);
    expect(r.resultado.furosAtualizados).toBeNull();
    expect(r.resultado.avisoRecalculo).toMatch(/NÃO foram recalculadas/);
  });

  it("recusa o arquivo inteiro com erros, dizendo quantas linhas e que nada foi gravado", async () => {
    const r = await importarCota(P, T, "mdt_anadem", null, enc("rodovia;km;cota\nBR-116/BA;1;99999\nBR-116/BA;2;99999\n"));
    expect(!r.ok && r.error).toMatch(/2 linha\(s\) com erro.*Nada foi gravado/);
  });
});

describe("recalcularCotas", () => {
  it("chama a função SQL uma vez para a concessão e devolve a contagem", async () => {
    m.rpcResult = { data: 3, error: null };
    expect(await recalcularCotas(P)).toEqual({ ok: true, furosAtualizados: 3 });
    expect(m.rpcCalls).toEqual([{ fn: "sondagem_recalcular_cotas", args: { p_projeto: P } }]);
  });
  it("erro da função vira erro explícito, nunca contagem", async () => {
    m.rpcResult = { data: null, error: { message: "x" } };
    const r = await recalcularCotas(P);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toMatch(/NÃO foram recalculadas/);
  });
});

describe("lerMarcos", () => {
  it("ordena por rodovia, km e id (desempate estável na paginação)", async () => {
    await analisarCota(P, "mdt_anadem", enc("rodovia;km;cota\nBR-116/BA;1;10\n"));
    expect(Object.keys(m.marcoEstados[0].filtros)).toEqual(expect.arrayContaining(["order:rodovia", "order:km", "order:id"]));
  });
});
