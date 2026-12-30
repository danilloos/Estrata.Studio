import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0197 (DECISÃO-223): `listAplicacoesByLote` lê `vw_aplicacao_lote`, não `aplicacao_cbuq.lote_id`.
 * Uma aplicação com cargas de dois lotes aparece nos dois, cada um com as toneladas DAQUELE lote, e indica os outros lotes.
 * Só o cliente do banco é simulado: responde por tabela e guarda os filtros de cada consulta.
 */
type Consulta = { tabela: string; filtros: Array<[string, ...unknown[]]> };
const consultas: Consulta[] = [];
const respostas: Record<string, unknown[][]> = {};

function builder(tabela: string) {
  const c: Consulta = { tabela, filtros: [] };
  consultas.push(c);
  const fila = respostas[tabela] ?? [];
  const idx = consultas.filter((x) => x.tabela === tabela).length - 1;
  const resp = () => ({ data: fila[idx] ?? fila[fila.length - 1] ?? [], error: null });
  const b: Record<string, unknown> = {};
  for (const m of ["select", "eq", "in", "is", "order"]) {
    b[m] = (...a: unknown[]) => {
      c.filtros.push([m, ...a]);
      return b;
    };
  }
  b.then = (res: (v: unknown) => void) => res(resp());
  return b;
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ from: (t: string) => builder(t) }) }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({ from: (t: string) => builder(t) }) }));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));

import { listAplicacoesByLote } from "../detalhe/queries";

const APL = (id: string, data: string) => ({ id, data_aplicacao: data, motivo_aplicacao: "manutencao_corretiva", quantidade_t: "23.000" });

beforeEach(() => {
  consultas.length = 0;
  for (const k of Object.keys(respostas)) delete respostas[k];
});

describe("listAplicacoesByLote (vw_aplicacao_lote)", () => {
  it("filtra pela visão por lote, não por aplicacao_cbuq.lote_id", async () => {
    respostas.vw_aplicacao_lote = [[]];
    await listAplicacoesByLote("lote-X");
    const daVisao = consultas.find((c) => c.tabela === "vw_aplicacao_lote");
    expect(daVisao?.filtros).toContainEqual(["eq", "lote_id", "lote-X"]);
    expect(consultas.some((c) => c.tabela === "aplicacao_cbuq" && c.filtros.some((f) => f[1] === "lote_id"))).toBe(false);
  });

  it("aplicação com dois lotes: no lote X mostra só as toneladas do lote X e 1 outro lote", async () => {
    respostas.vw_aplicacao_lote = [
      [{ aplicacao_id: "ap-1", quantidade_t: "5.000" }], // deste lote
      [
        { aplicacao_id: "ap-1", lote_id: "lote-X" },
        { aplicacao_id: "ap-1", lote_id: "lote-O" },
      ], // todos os lotes das aplicações achadas
    ];
    respostas.aplicacao_cbuq = [[APL("ap-1", "2026-12-10")]];
    const r = await listAplicacoesByLote("lote-X");
    expect(r).toHaveLength(1);
    expect(r[0].quantidade_aplicada_t).toBe(5);
    expect(r[0].outros_lotes).toBe(1);
    expect(r[0].id).toBe("ap-1");
  });

  it("aplicação antiga (um lote só): toneladas da linha e nenhum outro lote", async () => {
    respostas.vw_aplicacao_lote = [
      [{ aplicacao_id: "ap-2", quantidade_t: "4.000" }],
      [{ aplicacao_id: "ap-2", lote_id: "lote-O" }],
    ];
    respostas.aplicacao_cbuq = [[APL("ap-2", "2026-09-25")]];
    const r = await listAplicacoesByLote("lote-O");
    expect(r[0].quantidade_aplicada_t).toBe(4);
    expect(r[0].outros_lotes).toBe(0);
    expect(r[0].ticket).toBe("AP-2026-09-25-ap-2");
  });

  it("lote sem aplicação: lista vazia e não consulta a tabela de aplicações", async () => {
    respostas.vw_aplicacao_lote = [[]];
    expect(await listAplicacoesByLote("lote-Z")).toEqual([]);
    expect(consultas.some((c) => c.tabela === "aplicacao_cbuq")).toBe(false);
  });

  it("mantém a ordem da tabela (data decrescente) e ignora aplicação excluída (some da tabela)", async () => {
    respostas.vw_aplicacao_lote = [
      [
        { aplicacao_id: "ap-a", quantidade_t: "1.000" },
        { aplicacao_id: "ap-b", quantidade_t: "2.000" },
      ],
      [
        { aplicacao_id: "ap-a", lote_id: "L" },
        { aplicacao_id: "ap-b", lote_id: "L" },
      ],
    ];
    respostas.aplicacao_cbuq = [[APL("ap-b", "2026-12-11")]]; // ap-a excluída: a tabela não devolve
    const r = await listAplicacoesByLote("L");
    expect(r.map((x) => x.id)).toEqual(["ap-b"]);
    expect(r[0].quantidade_aplicada_t).toBe(2);
    const daTabela = consultas.find((c) => c.tabela === "aplicacao_cbuq");
    expect(daTabela?.filtros).toContainEqual(["is", "excluido_em", null]);
  });
});
