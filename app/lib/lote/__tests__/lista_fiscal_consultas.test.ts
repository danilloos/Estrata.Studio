import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 2b: quantas consultas ao banco a lista de lotes faz. Antes: as da própria lista (vínculos usina-obra + lotes = 2).
 * Fiscal da usina, depois: essas 2 + 1 leitura das fichas de TODOS os lotes da página + 2 de limites (os mesmos
 * do detalhe), qualquer que seja o número de lotes na página (nunca uma por linha).
 * Usa as funções reais de leitura; só o cliente do banco é simulado e conta as chamadas por tabela.
 */
const contagem: Record<string, number> = {};
const respostas: Record<string, unknown[]> = {};

function builder(tabela: string) {
  contagem[tabela] = (contagem[tabela] ?? 0) + 1;
  const resp = () => ({ data: respostas[tabela] ?? [], error: null, count: (respostas[tabela] ?? []).length });
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "or", "in", "is", "order", "range"]) b[m] = () => b;
  b.then = (res: (v: unknown) => void) => res(resp());
  return b;
}
const cliente = { from: (t: string) => builder(t) };

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => cliente }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => cliente }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn(), ehSoLaboratorio: async () => false }));

import { listLotes } from "../queries";
import { situacoesLaboratorioDosLotes } from "../detalhe/media";

const lotesDe = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `l${i}`, ticket: `T-${i}`, data_usinagem: "2026-11-03", quantidade_usinada_t: "80.000", status: "liberado",
    dosagem: { numero: "D1", tipo_ligante: "CAP", teor_ligante_alvo: "5.2" },
  }));

beforeEach(() => {
  for (const k of Object.keys(contagem)) delete contagem[k];
  for (const k of Object.keys(respostas)) delete respostas[k];
});

async function consultasDoFiscal(n: number) {
  respostas.lote_usinagem = lotesDe(n);
  const { rows } = await listLotes("obra-1", { page: 1 });
  const antes = Object.values(contagem).reduce((a, b) => a + b, 0);
  await situacoesLaboratorioDosLotes("obra-1", rows.map((r) => r.id));
  const total = Object.values(contagem).reduce((a, b) => a + b, 0);
  return { antes, total, fichas: contagem.ficha_en_saio ?? 0, limites: contagem.limite_aceite ?? 0 };
}

describe("consultas da lista de lotes", () => {
  it("antes (todos): a lista faz 2 consultas (vínculos usina-obra e lotes)", async () => {
    const r = await consultasDoFiscal(20);
    expect(r.antes).toBe(2);
  });

  it("fiscal da usina: +1 leitura de fichas e +2 de limites, igual para 2 ou 20 lotes", async () => {
    const pequena = await consultasDoFiscal(2);
    for (const k of Object.keys(contagem)) delete contagem[k];
    const grande = await consultasDoFiscal(20);
    expect(pequena).toEqual({ antes: 2, total: 5, fichas: 1, limites: 2 });
    expect(grande).toEqual({ antes: 2, total: 5, fichas: 1, limites: 2 });
  });
});
