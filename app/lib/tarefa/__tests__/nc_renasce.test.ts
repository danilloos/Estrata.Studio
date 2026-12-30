import { describe, it, expect, vi, beforeEach } from "vitest";
import type { TarefaFormValues } from "../schema";

type R = { data: unknown; error: unknown };

/**
 * Mock por fila: cada `maybeSingle()` em `tarefa` consome o próximo resultado,
 * na ordem em que `createTarefa` consulta: (1) NC aberta da origem,
 * (2) última NC terminada da origem, (3) insert, (4) NC aberta de novo se o
 * insert perder a corrida (23505).
 */
let fila: R[] = [];
let inserts: Record<string, unknown>[] = [];
let rpcs: { fn: string; args: Record<string, unknown> }[] = [];
let rpcResult: R = { data: null, error: null };
let rpcPorFuncao: Record<string, R> = {};

function chain(): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "not", "in", "order", "limit"]) c[m] = () => c;
  c.insert = (p: Record<string, unknown>) => {
    inserts.push(p);
    return c;
  };
  c.maybeSingle = () => Promise.resolve(fila.shift() ?? { data: null, error: null });
  return c;
}

const supabaseMock = {
  from: (table: string) => {
    if (table === "tarefa") return chain();
    if (table === "tarefa_atribuicao") {
      return {
        select: () => ({ eq: () => ({ is: () => ({ data: [], error: null }) }) }),
        upsert: () => Promise.resolve({ data: null, error: null }),
      };
    }
    if (table === "app_user") {
      return {
        select: () => ({
          eq: () => ({ maybeSingle: () => Promise.resolve({ data: { tenant_id: "tenant-1" }, error: null }) }),
        }),
      };
    }
    return chain();
  },
  rpc: (fn: string, args: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    return Promise.resolve(rpcPorFuncao[fn] ?? rpcResult);
  },
};

vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => supabaseMock }));
vi.mock("@/lib/notifications/templates", () => ({
  notificarAtribuicaoTarefa: vi.fn(async () => undefined),
  notificarMencaoTarefa: vi.fn(async () => undefined),
}));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));

import { createTarefa } from "../queries";

const values: TarefaFormValues = {
  titulo: "NC da ficha",
  descricao: "",
  prioridade: "alta",
  data_fim_planejada: "",
  responsaveis: [],
  apoios: [],
};
const args = {
  obraId: "obra-1",
  values,
  origem: { tipo: "nc" as const, id: "ficha-1" },
  criadoPor: "user-1",
};

beforeEach(() => {
  fila = [];
  inserts = [];
  rpcs = [];
  rpcResult = { data: null, error: null };
  rpcPorFuncao = {};
});

describe("createTarefa com origem NC que já teve NC", () => {
  it("NC ainda aberta: reaproveita, sem insert e sem consultar a medida", async () => {
    fila = [{ data: { id: "nc-aberta" }, error: null }];
    const r = await createTarefa(args);
    expect(r).toEqual({ ok: true, id: "nc-aberta", reaproveitada: true });
    expect(inserts).toEqual([]);
    expect(rpcs).toEqual([]);
  });

  it("NC anterior encerrada: abre outra e devolve a anterior", async () => {
    fila = [
      { data: null, error: null },
      { data: { id: "nc-velha", numero: "NC-2026-0012", etapa_nc: "encerrada", tarefa_nc: { ficha_medidas_hash: null } }, error: null },
      { data: { id: "nc-nova" }, error: null },
    ];
    const r = await createTarefa(args);
    expect(r).toEqual({ ok: true, id: "nc-nova", anterior: { id: "nc-velha", numero: "NC-2026-0012", etapa: "encerrada" } });
    expect(inserts).toHaveLength(1);
    expect(rpcs).toEqual([]);
  });

  it("NC anterior cancelada e medidas iguais: não abre nada", async () => {
    fila = [
      { data: null, error: null },
      { data: { id: "nc-canc", numero: "NC-2026-0007", etapa_nc: "cancelada", tarefa_nc: { ficha_medidas_hash: "abc" } }, error: null },
    ];
    // 0230: o banco compara com a marca certa de cada NC (nova ou antiga) e diz se a ficha mudou.
    rpcPorFuncao = { nc_ficha_mudou_desde_cancelamento: { data: false, error: null } };
    const r = await createTarefa(args);
    expect(r).toEqual({
      ok: true,
      id: "nc-canc",
      ignorada: true,
      anterior: { id: "nc-canc", numero: "NC-2026-0007", etapa: "cancelada" },
    });
    expect(inserts).toEqual([]);
    expect(rpcs).toEqual([{ fn: "nc_ficha_mudou_desde_cancelamento", args: { p_nc: "nc-canc" } }]);
  });

  it("NC anterior cancelada e medida mudou: abre outra ligada à cancelada", async () => {
    fila = [
      { data: null, error: null },
      { data: { id: "nc-canc", numero: "NC-2026-0007", etapa_nc: "cancelada", tarefa_nc: { ficha_medidas_hash: "abc" } }, error: null },
      { data: { id: "nc-nova" }, error: null },
    ];
    rpcPorFuncao = { nc_ficha_mudou_desde_cancelamento: { data: true, error: null } };
    const r = await createTarefa(args);
    expect(r).toEqual({ ok: true, id: "nc-nova", anterior: { id: "nc-canc", numero: "NC-2026-0007", etapa: "cancelada" } });
    expect(inserts).toHaveLength(1);
  });

  it("a comparação falha (erro do banco): na dúvida abre outra NC", async () => {
    fila = [
      { data: null, error: null },
      { data: { id: "nc-canc", numero: "NC-2026-0007", etapa_nc: "cancelada", tarefa_nc: { ficha_medidas_hash: "abc" } }, error: null },
      { data: { id: "nc-nova" }, error: null },
    ];
    rpcPorFuncao = { nc_ficha_mudou_desde_cancelamento: { data: null, error: { code: "XX000", message: "falhou" } } };
    const r = await createTarefa(args);
    expect(r).toMatchObject({ ok: true, id: "nc-nova", anterior: { id: "nc-canc" } });
    expect(inserts).toHaveLength(1);
  });

  it("aplicativo novo em banco sem a 0230 (função inexistente): compara pela marca antiga", async () => {
    fila = [
      { data: null, error: null },
      { data: { id: "nc-canc", numero: "NC-2026-0007", etapa_nc: "cancelada", tarefa_nc: { ficha_medidas_hash: "abc" } }, error: null },
    ];
    rpcPorFuncao = {
      nc_ficha_mudou_desde_cancelamento: { data: null, error: { code: "PGRST202", message: "Could not find the function" } },
      ficha_medidas_hash: { data: "abc", error: null },
    };
    const r = await createTarefa(args);
    expect(r).toMatchObject({ ok: true, id: "nc-canc", ignorada: true });
    expect(inserts).toEqual([]);
    expect(rpcs.map((x) => x.fn)).toEqual(["nc_ficha_mudou_desde_cancelamento", "ficha_medidas_hash"]);
  });

  it("NC cancelada antiga, sem medida guardada: abre outra", async () => {
    fila = [
      { data: null, error: null },
      { data: { id: "nc-canc", numero: "NC-2026-0003", etapa_nc: "cancelada", tarefa_nc: [{ ficha_medidas_hash: null }] }, error: null },
      { data: { id: "nc-nova" }, error: null },
    ];
    const r = await createTarefa(args);
    expect(r).toMatchObject({ ok: true, id: "nc-nova", anterior: { id: "nc-canc" } });
    expect(rpcs).toEqual([]);
  });

  it("insert perde a corrida (23505): reaproveita a NC aberta que ganhou", async () => {
    fila = [
      { data: null, error: null },
      { data: null, error: null },
      { data: null, error: { code: "23505", message: "duplicate key" } },
      { data: { id: "nc-vencedora" }, error: null },
    ];
    const r = await createTarefa(args);
    expect(r).toEqual({ ok: true, id: "nc-vencedora", reaproveitada: true });
  });

  it("origem nova (nenhuma NC antes): cria sem anterior", async () => {
    fila = [{ data: null, error: null }, { data: null, error: null }, { data: { id: "nc-nova" }, error: null }];
    const r = await createTarefa(args);
    expect(r).toEqual({ ok: true, id: "nc-nova" });
  });
});

describe("createTarefa de tipo que não é NC", () => {
  it("mantém a regra antiga: qualquer tarefa existente da origem é reaproveitada", async () => {
    fila = [{ data: { id: "lote-1" }, error: null }];
    const r = await createTarefa({ ...args, origem: { tipo: "lote", id: "lote-x" } });
    expect(r).toEqual({ ok: true, id: "lote-1" });
    expect(inserts).toEqual([]);
  });
});
