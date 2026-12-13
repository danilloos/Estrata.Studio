import { describe, it, expect, vi, beforeEach } from "vitest";

/** 4b-c: erro na leitura das ocorrências vira ERRO (não lista vazia nem abertura inventada). */
const h = vi.hoisted(() => ({ res: {} as Record<string, { data: unknown; error: unknown }> }));

function builder(tabela: string) {
  const b: Record<string, unknown> = {};
  for (const op of ["select", "eq", "order", "is", "or"]) b[op] = () => b;
  b.maybeSingle = async () => h.res[tabela] ?? { data: null, error: null };
  b.then = (r: (v: unknown) => unknown) => Promise.resolve(h.res[tabela] ?? { data: [], error: null }).then(r);
  return b;
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ from: (t: string) => builder(t) }) }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: vi.fn() }));
vi.mock("@/lib/notifications/templates", () => ({ notificarNcAberta: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../../queries", () => ({ createTarefa: vi.fn(), listMembrosObra: vi.fn() }));

import { listOcorrenciasNc } from "../queries";
import { PREFIXO_OCORRENCIA_LOCALIZACAO } from "../ocorrencias";

beforeEach(() => {
  h.res = {
    tarefa: { data: { origem_id: "localizacao:s1" }, error: null },
    tarefa_comentario: { data: [{ id: "c1", conteudo: `${PREFIXO_OCORRENCIA_LOCALIZACAO}carga GPSA-AA5K x.`, criado_em: "2026-12-01T11:00:00Z" }], error: null },
    saida_carga: { data: [
      { id: "s1", codigo: "GPSA-AA4N", data_hora: "2026-12-01T10:00:00Z" },
      { id: "s2", codigo: "GPSA-AA5K", data_hora: "2026-12-01T11:00:00Z" },
    ], error: null },
  };
});

describe("listOcorrenciasNc", () => {
  it("abertura pela origem da NC + ocorrências do banco", async () => {
    const r = await listOcorrenciasNc("nc-1");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.itens.map((i) => [i.codigo, i.abertura])).toEqual([["GPSA-AA4N", true], ["GPSA-AA5K", false]]);
  });

  it("6b: NC da descarga — abertura pela origem 'descarga-localizacao:<id>' e links para o detalhe da descarga", async () => {
    h.res.tarefa = { data: { origem_id: "descarga-localizacao:d1" }, error: null };
    h.res.saida_carga = { data: [], error: null };
    h.res.descarga_carga = { data: [
      { id: "d1", codigo: "GPSA-AA4N", data_hora: "2026-12-01T10:00:00Z" },
      { id: "d2", codigo: "GPSA-AA5K", data_hora: "2026-12-01T11:00:00Z" },
    ], error: null };
    const r = await listOcorrenciasNc("nc-1");
    expect(r.ok && r.itens.map((i) => [i.codigo, i.href, i.abertura])).toEqual([
      ["GPSA-AA4N", "/descarga/d1", true],
      ["GPSA-AA5K", "/descarga/d2", false],
    ]);
  });

  it.each(["tarefa", "tarefa_comentario", "saida_carga", "descarga_carga"])("erro ao ler %s devolve erro", async (t) => {
    h.res[t] = { data: null, error: { code: "XX000", message: "x" } };
    expect(await listOcorrenciasNc("nc-1")).toEqual({ ok: false });
  });
});
