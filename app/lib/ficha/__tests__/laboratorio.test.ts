import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0227: o laboratório lê obra, equipamento e lote só pelas visões mínimas. O que a visão devolve é provado em banco
 * (C1342 a C1344); aqui, que as leituras vão às visões (nunca às tabelas) e que erro vira lista vazia.
 */
const { fromMock } = vi.hoisted(() => ({ fromMock: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ from: fromMock }) }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));

import {
  listEquipamentosDaFichaLaboratorio,
  listEquipamentosLaboratorio,
  listLotesLaboratorio,
  listObrasLaboratorio,
} from "../laboratorio";

/** Cadeia do PostgREST: cada passo devolve a própria cadeia; `await` resolve para o resultado combinado. */
function cadeia(resultado: { data: unknown; error: unknown }, maybeSingle?: { data: unknown; error: unknown }) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "order", "limit"]) c[m] = vi.fn(() => c);
  c.maybeSingle = vi.fn(async () => maybeSingle ?? resultado);
  c.then = (res: (v: unknown) => unknown) => Promise.resolve(resultado).then(res);
  return c;
}

describe("leituras do laboratório (visões mínimas)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("obras: lê vw_laboratorio_obra (id, nome)", async () => {
    const c = cadeia({ data: [{ id: "o1", nome: "Obra A" }], error: null });
    fromMock.mockReturnValue(c);
    expect(await listObrasLaboratorio()).toEqual([{ id: "o1", nome: "Obra A" }]);
    expect(fromMock).toHaveBeenCalledWith("vw_laboratorio_obra");
    expect(c.select).toHaveBeenCalledWith("id, nome");
  });

  it("equipamentos: lê vw_laboratorio_equipamento (identificação)", async () => {
    fromMock.mockReturnValue(cadeia({ data: [{ id: "e1", codigo: "EQ-1", descricao: "Prensa", ativo: true }], error: null }));
    expect(await listEquipamentosLaboratorio()).toEqual([{ id: "e1", codigo: "EQ-1", descricao: "Prensa", ativo: true }]);
    expect(fromMock).toHaveBeenCalledWith("vw_laboratorio_equipamento");
  });

  it("lotes: lê vw_laboratorio_lote da obra e monta o rótulo ticket (dd/mm/aaaa)", async () => {
    const c = cadeia({ data: [{ id: "l1", ticket: "T-9", data_usinagem: "2026-09-25" }], error: null });
    fromMock.mockReturnValue(c);
    expect(await listLotesLaboratorio("o1")).toEqual([{ id: "l1", rotulo: "T-9 (25/09/2026)" }]);
    expect(fromMock).toHaveBeenCalledWith("vw_laboratorio_lote");
    expect(c.eq).toHaveBeenCalledWith("obra_id", "o1");
  });

  it("lotes: o lote atual fora dos mais recentes entra na lista", async () => {
    const c = cadeia({ data: [], error: null }, { data: { id: "l2", ticket: "T-1", data_usinagem: "2026-01-02" }, error: null });
    fromMock.mockReturnValue(c);
    expect(await listLotesLaboratorio("o1", "l2")).toEqual([{ id: "l2", rotulo: "T-1 (02/01/2026)" }]);
  });

  it("equipamentos da ficha: cruza o vínculo com a visão; sem vínculo, lista vazia", async () => {
    fromMock.mockImplementation((tabela: string) =>
      tabela === "ficha_equipamento"
        ? cadeia({ data: [{ equipamento_id: "e1" }], error: null })
        : cadeia({
            data: [
              { id: "e1", codigo: "EQ-1", descricao: "Prensa", ativo: true },
              { id: "e2", codigo: "EQ-2", descricao: "Estufa", ativo: true },
            ],
            error: null,
          })
    );
    expect((await listEquipamentosDaFichaLaboratorio("f1")).map((e) => e.id)).toEqual(["e1"]);
    fromMock.mockImplementation(() => cadeia({ data: [], error: null }));
    expect(await listEquipamentosDaFichaLaboratorio("f1")).toEqual([]);
  });

  it("erro de leitura devolve lista vazia, nunca lança", async () => {
    fromMock.mockReturnValue(cadeia({ data: null, error: { message: "boom" } }));
    expect(await listObrasLaboratorio()).toEqual([]);
    expect(await listEquipamentosLaboratorio()).toEqual([]);
    expect(await listLotesLaboratorio("o1")).toEqual([]);
  });
});
