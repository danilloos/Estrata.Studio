import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250 fatia 4a (item 9 da DECISÃO-78): leitores de `lote_usinagem` que filtravam só
 * `.eq("obra_id", obra)` passam a usar `filtroLotesDaObra` (fatia 3): o lote antigo da
 * obra + o lote novo (sem obra) das usinas ligadas à obra. Com o escopo da obra o1
 * ligada à usina u1, a consulta pede `obra_id.eq.o1,and(obra_id.is.null,usina_id.in.(u1))`:
 * o lote da usina u1 aparece; o de usina não ligada fica fora do `.or`.
 * (O escopo em si está testado em escopo.test.ts; a RLS repete a regra.)
 */
const ESCOPO = "obra_id.eq.o1,and(obra_id.is.null,usina_id.in.(u1))";
const chamadas: { tabela: string; op: string; args: unknown[] }[] = [];

function builder(tabela: string) {
  const b: Record<string, unknown> = {};
  for (const op of ["select", "eq", "neq", "or", "gte", "lt", "in", "not", "is", "ilike", "order", "limit", "range"]) {
    b[op] = (...args: unknown[]) => {
      chamadas.push({ tabela, op, args });
      return b;
    };
  }
  b.maybeSingle = () =>
    Promise.resolve({ data: tabela === "estoque_pilha" ? { id: "p1", nome: "Pilha" } : null, error: null });
  b.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(r);
  return b;
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ from: (t: string) => builder(t) }) }));
const volumeNaObra = vi.hoisted(() => vi.fn(async (_s: unknown, _o: string, lotes: unknown[]) => lotes));
vi.mock("@/lib/lote/escopo", () => ({ filtroLotesDaObra: async () => ESCOPO, volumeNaObra }));

import { getUsinagemKpis } from "@/lib/lote/queries";
import { listLotesForEnsaioSelect } from "@/lib/ensaio/queries";
import { getLoteByTicket } from "@/lib/lote/qr/queries";
import { getHomeCadeia, getHomeKpis } from "@/lib/home/queries";
import { getProducaoAplicacaoMensal, getRelatorioCapMensal } from "@/lib/bi/queries";
import { getCepKpi } from "@/lib/cep/series";
import { getDisponibilidadeRap, listLotesByPilha } from "@/lib/pilha/queries";

beforeEach(() => {
  chamadas.length = 0;
  volumeNaObra.mockClear();
});

// DECISÃO-80: quem SOMA volume passa as linhas por volumeNaObra (lote da usina conta só
// as saídas com destino = a obra); os testes de volumeNaObra estão em escopo.test.ts.
const SOMAM_VOLUME: [string, () => Promise<unknown>][] = [
  ["getHomeKpis (home)", () => getHomeKpis("o1")],
  ["getProducaoAplicacaoMensal (BI)", () => getProducaoAplicacaoMensal("o1")],
  ["getRelatorioCapMensal (BI)", () => getRelatorioCapMensal("o1")],
];
// Pilha de RAP fica com o lote inteiro (Ruling 4a-b): o RAP sai fisicamente da pilha para o
// lote todo, qualquer que seja o destino da massa.

describe("volume por obra (DECISÃO-80)", () => {
  it.each(SOMAM_VOLUME)("%s usa volumeNaObra com a obra e lê id/obra_id", async (_n, chamar) => {
    await chamar();
    expect(volumeNaObra).toHaveBeenCalled();
    expect(volumeNaObra.mock.calls.every((c) => c[1] === "o1")).toBe(true);
    const selects = lotes().filter((c) => c.op === "select").map((c) => String(c.args[0]));
    expect(selects.some((s) => s.includes("obra_id") && /\bid\b/.test(s))).toBe(true);
  });
});

function lotes() {
  return chamadas.filter((c) => c.tabela === "lote_usinagem");
}

const CASOS: [string, () => Promise<unknown>][] = [
  ["getUsinagemKpis (KPI de usinagem)", () => getUsinagemKpis("o1")],
  ["listLotesForEnsaioSelect (select de lote do ensaio)", () => listLotesForEnsaioSelect("o1")],
  ["getLoteByTicket (QR de campo)", () => getLoteByTicket("o1", "SAI01-20261201-001")],
  ["getHomeKpis (home)", () => getHomeKpis("o1")],
  ["getHomeCadeia (home)", () => getHomeCadeia("o1")],
  ["getProducaoAplicacaoMensal (BI)", () => getProducaoAplicacaoMensal("o1")],
  ["getRelatorioCapMensal (BI)", () => getRelatorioCapMensal("o1")],
  ["getCepKpi (CEP)", () => getCepKpi("o1")],
  ["listLotesByPilha (pilha)", () => listLotesByPilha("p1", "o1")],
];

describe("leitores de lote veem o lote novo da usina ligada à obra", () => {
  it.each(CASOS)("%s filtra pelo escopo da obra, não só por obra_id", async (_nome, chamar) => {
    await chamar();
    const ls = lotes();
    expect(ls.length).toBeGreaterThan(0);
    expect(ls.filter((c) => c.op === "or").map((c) => c.args[0])).toContain(ESCOPO);
    expect(ls.some((c) => c.op === "eq" && c.args[0] === "obra_id")).toBe(false);
  });

  it("getDisponibilidadeRap (pilha) soma os lotes pelo escopo", async () => {
    await getDisponibilidadeRap("p1", "o1");
    expect(lotes().filter((c) => c.op === "or").map((c) => c.args[0])).toContain(ESCOPO);
    expect(lotes().some((c) => c.op === "eq" && c.args[0] === "obra_id")).toBe(false);
  });
});
