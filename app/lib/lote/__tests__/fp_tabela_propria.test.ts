import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0180: o fator de pagamento mora em `lote_usinagem_fp` (fechada a quem não vê relatórios).
 * - `getLoteById` não pede mais as colunas fp_* do lote (elas não existem mais);
 * - `getFpDoLote` lê a tabela nova, normalizando os tipos dos dois caminhos do banco (API de dados e driver direto);
 * - `updateLoteFP` grava na tabela nova (upsert por lote), sem mandar cliente nem obra (o banco herda do lote).
 */
type Resp = { data: unknown; error: unknown };
const calls: Array<{ tabela: string; select?: string; upsert?: unknown; opts?: unknown; eq?: [string, unknown] }> = [];
let respostas: Record<string, Resp> = {};

function builder(tabela: string) {
  const reg: (typeof calls)[number] = { tabela };
  calls.push(reg);
  const b: Record<string, unknown> = {
    select: (s: string) => ((reg.select = s), b),
    upsert: (v: unknown, o: unknown) => ((reg.upsert = v), (reg.opts = o), b),
    eq: (c: string, v: unknown) => ((reg.eq = [c, v]), b),
    or: () => b,
    maybeSingle: () => Promise.resolve(respostas[tabela] ?? { data: null, error: null }),
    then: (res: (v: Resp) => void) => res(respostas[tabela] ?? { data: [], error: null }),
  };
  return b;
}
const cliente = { from: (t: string) => builder(t) };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => cliente }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => cliente }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("../saida/queries", () => ({ dispararSaidaLoteAutomatica: vi.fn() }));

import { getFpDoLote, getLoteById, numeroDaNotaDaUsina, updateLoteFP } from "../detalhe/queries";

beforeEach(() => {
  calls.length = 0;
  respostas = {};
});

describe("getLoteById (sem o fator)", () => {
  it("não pede colunas fp_* ao lote e devolve o fator vazio", async () => {
    respostas.lote_usinagem = {
      data: {
        id: "l1", ticket: "T-1", data_usinagem: "2026-11-03", quantidade_usinada_t: "100.000", status: "liberado",
        dosagem: { numero: "D1", tipo_ligante: "CAP", teor_ligante_alvo: "5.2" },
      },
      error: null,
    };
    const lote = await getLoteById("l1", "obra-1");
    const sel = calls.find((c) => c.tabela === "lote_usinagem")?.select ?? "";
    expect(sel).not.toMatch(/\bfp_/);
    expect(lote?.fp_calculado).toBeNull();
    expect(lote?.fp_status).toBeNull();
  });
});

describe("numeroDaNotaDaUsina (0248)", () => {
  it("lê só o número, pela visão sem preço", async () => {
    respostas.vw_nota_fiscal_usina = { data: { numero: "NF-1" }, error: null };
    expect(await numeroDaNotaDaUsina("nf-1")).toBe("NF-1");
    expect(calls).toEqual([{ tabela: "vw_nota_fiscal_usina", select: "numero", eq: ["id", "nf-1"] }]);
  });

  it("nota fora do alcance ou visão ausente no banco: nulo, sem derrubar a tela", async () => {
    expect(await numeroDaNotaDaUsina("nf-1")).toBeNull();
    respostas.vw_nota_fiscal_usina = { data: null, error: { code: "PGRST205" } };
    expect(await numeroDaNotaDaUsina("nf-1")).toBeNull();
  });
});

describe("getFpDoLote", () => {
  it("lê a tabela nova pelo id do lote", async () => {
    respostas.lote_usinagem_fp = { data: null, error: null };
    await getFpDoLote("l1");
    const c = calls.find((x) => x.tabela === "lote_usinagem_fp");
    expect(c?.select).toMatch(/fp_calculado/);
    expect(c?.eq).toEqual(["lote_id", "l1"]);
  });

  it("API de dados: número e texto de data passam como estão", async () => {
    respostas.lote_usinagem_fp = {
      data: { fp_calculado: 0.987, fp_status: "aprovado", fp_parametro_limitante: "teor_betume", fp_calculado_em: "2026-11-04T10:00:00+00:00" },
      error: null,
    };
    expect(await getFpDoLote("l1")).toEqual({
      fp_calculado: 0.987, fp_status: "aprovado", fp_parametro_limitante: "teor_betume", fp_calculado_em: "2026-11-04T10:00:00+00:00",
    });
  });

  it("driver direto: numeric como texto vira número e timestamp como Date vira texto ISO", async () => {
    respostas.lote_usinagem_fp = {
      data: { fp_calculado: "0.987", fp_status: "aprovado", fp_parametro_limitante: null, fp_calculado_em: new Date("2026-11-04T10:00:00.000Z") },
      error: null,
    };
    const r = await getFpDoLote("l1");
    expect(r.fp_calculado).toBe(0.987);
    expect(typeof r.fp_calculado).toBe("number");
    expect(r.fp_calculado_em).toBe("2026-11-04T10:00:00.000Z");
  });

  it("sem linha ou com erro de leitura: tudo vazio, sem lançar", async () => {
    const vazio = { fp_calculado: null, fp_status: null, fp_parametro_limitante: null, fp_calculado_em: null };
    respostas.lote_usinagem_fp = { data: null, error: null };
    expect(await getFpDoLote("l1")).toEqual(vazio);
    respostas.lote_usinagem_fp = { data: null, error: { code: "42P01", message: "relation does not exist" } };
    expect(await getFpDoLote("l1")).toEqual(vazio);
  });
});

describe("updateLoteFP", () => {
  beforeEach(() => {
    respostas.lote_usinagem = { data: { id: "l1" }, error: null };
  });

  it("lote fora do escopo da obra: não grava nada", async () => {
    respostas.lote_usinagem = { data: null, error: null };
    const r = await updateLoteFP("l1", "obra-1", { fp: 1, status: "aprovado", parametroLimitante: null });
    expect(r.ok).toBe(false);
    expect(calls.some((c) => c.tabela === "lote_usinagem_fp")).toBe(false);
  });

  it("grava na tabela nova (upsert por lote), sem cliente nem obra no corpo", async () => {
    respostas.lote_usinagem_fp = { data: { lote_id: "l1" }, error: null };
    const r = await updateLoteFP("l1", "obra-1", { fp: 0.987, status: "aprovado", parametroLimitante: "teor_betume" });
    expect(r).toEqual({ ok: true });
    expect(calls.some((c) => c.tabela === "lote_usinagem" && c.upsert !== undefined)).toBe(false);
    const c = calls.find((x) => x.tabela === "lote_usinagem_fp");
    expect(c?.opts).toEqual({ onConflict: "lote_id" });
    const corpo = c?.upsert as Record<string, unknown>;
    expect(corpo).toMatchObject({ lote_id: "l1", fp_calculado: 0.987, fp_status: "aprovado", fp_parametro_limitante: "teor_betume" });
    expect(typeof corpo.fp_calculado_em).toBe("string");
    expect(corpo).not.toHaveProperty("tenant_id");
    expect(corpo).not.toHaveProperty("obra_id");
  });

  it("fator nulo zera tudo, inclusive a data do cálculo", async () => {
    respostas.lote_usinagem_fp = { data: { lote_id: "l1" }, error: null };
    await updateLoteFP("l1", "obra-1", { fp: null, status: null, parametroLimitante: null });
    const corpo = calls.find((x) => x.tabela === "lote_usinagem_fp")?.upsert as Record<string, unknown>;
    expect(corpo).toMatchObject({ fp_calculado: null, fp_status: null, fp_parametro_limitante: null, fp_calculado_em: null });
  });

  it("nenhuma linha gravada (sem permissão ou lote fora do acesso): erro, não sucesso", async () => {
    respostas.lote_usinagem_fp = { data: null, error: null };
    const r = await updateLoteFP("l1", "obra-1", { fp: 1, status: "aprovado", parametroLimitante: null });
    expect(r.ok).toBe(false);
  });

  it("erro do banco: devolve a frase, sem lançar", async () => {
    respostas.lote_usinagem_fp = { data: null, error: { code: "42501", message: "rls" } };
    const r = await updateLoteFP("l1", "obra-1", { fp: 1, status: "aprovado", parametroLimitante: null });
    expect(r.ok).toBe(false);
  });
});
