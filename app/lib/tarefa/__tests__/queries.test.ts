import { describe, it, expect, vi, beforeEach } from "vitest";
import type { TarefaFormValues } from "../schema";

type QueryResult = { data: unknown; error: unknown };

/**
 * Mock por fila: cada chamada a `.from("tarefa")` consome o próximo
 * resultado da fila (`tarefaQueue`), na ordem em que `createTarefa` as
 * dispara ("select existente" → "insert"). Necessário porque as 2 chamadas
 * miram a MESMA tabela com resultados DIFERENTES — o mock table-keyed
 * simples (1 resultado por tabela) usado nos outros `queries.test.ts` não
 * serve aqui (mesmo achado documentado em `producao/__tests__` p/ contador
 * sequencial).
 */
let tarefaQueue: QueryResult[] = [];
let atribuicaoResult: QueryResult = { data: null, error: null };
let atribuicaoAtivas: { user_id: string }[] = [];

function makeTarefaChain(): Record<string, unknown> {
  const chain: Record<string, unknown> = {
    eq: () => chain,
    is: () => chain,
    select: () => chain,
    maybeSingle: () => Promise.resolve(tarefaQueue.shift() ?? { data: null, error: null }),
    insert: () => chain,
  };
  return chain;
}

function buildSupabase() {
  return {
    from: (table: string) => {
      if (table === "tarefa") return makeTarefaChain();
      if (table === "tarefa_atribuicao") {
        return {
          select: () => ({
            eq: () => ({
              is: () => ({ data: atribuicaoAtivas, error: null }),
            }),
          }),
          upsert: () => Promise.resolve(atribuicaoResult),
        };
      }
      if (table === "app_user") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { tenant_id: TENANT_ID }, error: null }),
            }),
            in: () =>
              Promise.resolve({
                data: [
                  { id: "user-1", nome: "User Um", email: "u1@x.com" },
                  { id: "user-2", nome: "User Dois", email: "u2@x.com" },
                ],
                error: null,
              }),
          }),
        };
      }
      return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) };
    },
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/notifications/templates", () => ({
  notificarAtribuicaoTarefa: vi.fn(async () => undefined),
  notificarMencaoTarefa: vi.fn(async () => undefined),
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "user-1" }),
}));

import {
  createTarefa,
  lerPosicoesTarefas,
  listMinhasTarefas,
  listTarefasObra,
  rebalancearColunaTarefa,
  reordenarTarefa,
  updateTarefaStatus,
} from "../queries";
import { fecharCardSeFichasCompletas } from "../card_lote/queries";

const OBRA_ID = "obra-1";
const TENANT_ID = "tenant-1";
const USER_ID = "user-1";

function baseValues(overrides: Partial<TarefaFormValues> = {}): TarefaFormValues {
  return {
    titulo: "Amostragem devida",
    descricao: "",
    prioridade: "media",
    data_fim_planejada: "",
    responsaveis: [USER_ID],
    apoios: [],
    ...overrides,
  };
}

beforeEach(() => {
  tarefaQueue = [];
  atribuicaoAtivas = [];
  atribuicaoResult = { data: null, error: null };
  supabaseMock = buildSupabase();
});

describe("createTarefa", () => {
  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = {
      from: (table: string) => {
        if (table === "app_user") {
          return { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null, error: null }) }) }) };
        }
        return makeTarefaChain();
      },
    };
    const result = await createTarefa({ obraId: OBRA_ID, values: baseValues(), criadoPor: USER_ID });
    expect(result.ok).toBe(false);
  });

  it("cria tarefa manual (sem origem) com sucesso", async () => {
    tarefaQueue = [{ data: { id: "tarefa-1" }, error: null }]; // só o insert (sem select-existente pra manual)
    const result = await createTarefa({ obraId: OBRA_ID, values: baseValues(), criadoPor: USER_ID });
    expect(result).toEqual({ ok: true, id: "tarefa-1" });
  });

  it("cria tarefa com origem nova (nenhuma existente) — insert direto", async () => {
    tarefaQueue = [
      { data: null, error: null }, // select existente → nenhuma
      { data: { id: "tarefa-nova" }, error: null }, // insert
    ];
    const result = await createTarefa({
      obraId: OBRA_ID,
      values: baseValues(),
      origem: { tipo: "amostragem", id: "pct__FE17__default", href: "/ensaios", tituloSugerido: "FE17" },
      criadoPor: USER_ID,
    });
    expect(result).toEqual({ ok: true, id: "tarefa-nova" });
  });

  it("reusa tarefa existente com a mesma origem (idempotência) — não insere de novo", async () => {
    tarefaQueue = [{ data: { id: "tarefa-existente" }, error: null }]; // select existente encontra
    const result = await createTarefa({
      obraId: OBRA_ID,
      values: baseValues(),
      origem: { tipo: "amostragem", id: "pct__FE17__default" },
      criadoPor: USER_ID,
    });
    expect(result).toEqual({ ok: true, id: "tarefa-existente" });
  });

  it("propaga erro traduzido de duplicate key no insert", async () => {
    tarefaQueue = [
      { data: null, error: null }, // select existente → nenhuma
      { data: null, error: { message: "duplicate key value violates unique constraint" } },
    ];
    const result = await createTarefa({
      obraId: OBRA_ID,
      values: baseValues(),
      origem: { tipo: "amostragem", id: "pct__FE17__default" },
      criadoPor: USER_ID,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("já existe para esta origem");
  });

  it("propaga erro de sincronização de atribuições", async () => {
    tarefaQueue = [{ data: { id: "tarefa-1" }, error: null }];
    atribuicaoResult = { data: null, error: { message: "boom" } };
    const result = await createTarefa({ obraId: OBRA_ID, values: baseValues(), criadoPor: USER_ID });
    expect(result.ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// fecharCardSeFichasCompletas (funil control-usina, 2026-08-24)
// ---------------------------------------------------------------------------

describe("fecharCardSeFichasCompletas", () => {
  /**
   * Mock dedicado: `tarefa_ficha` responde de forma diferente por CHAMADA
   * (1ª = busca tarefa(s) vinculadas à ficha que disparou; 2ª+ = busca as
   * fichas-irmãs de cada tarefa) — fila própria, mesmo motivo do mock de
   * `createTarefa` acima (2 formatos de resposta na mesma tabela).
   */
  let vinculoPorFicha: { tarefa_id: string }[] = [];
  let irmasPorTarefa: Record<string, { ficha_id: string; ficha_en_saio: { status: string } }[]> = {};
  let updateChamadas: { tarefaId: string; statusFiltro: string[] }[] = [];

  function buildFecharSupabase() {
    return {
      from: (table: string) => {
        if (table === "tarefa_ficha") {
          return {
            select: (cols: string) => ({
              eq: (col: string, value: string) => {
                if (col === "ficha_id") {
                  return Promise.resolve({ data: vinculoPorFicha, error: null });
                }
                // col === "tarefa_id" — busca irmãs
                return Promise.resolve({ data: irmasPorTarefa[value] ?? [], error: null });
              },
            }),
          };
        }
        if (table === "tarefa") {
          return {
            update: () => ({
              eq: (_col: string, tarefaId: string) => ({
                in: (_col2: string, statusFiltro: string[]) => {
                  updateChamadas.push({ tarefaId, statusFiltro });
                  return Promise.resolve({ data: null, error: null });
                },
              }),
            }),
          };
        }
        return { select: () => ({ eq: () => Promise.resolve({ data: null, error: null }) }) };
      },
    };
  }

  beforeEach(() => {
    vinculoPorFicha = [];
    irmasPorTarefa = {};
    updateChamadas = [];
    supabaseMock = buildFecharSupabase() as unknown as typeof supabaseMock;
  });

  it("ficha sem card vinculado — não faz nada", async () => {
    vinculoPorFicha = [];
    await fecharCardSeFichasCompletas("ficha-1");
    expect(updateChamadas).toHaveLength(0);
  });

  it("as 2 fichas do card estão terminais — fecha", async () => {
    vinculoPorFicha = [{ tarefa_id: "tarefa-1" }];
    irmasPorTarefa["tarefa-1"] = [
      { ficha_id: "ficha-1", ficha_en_saio: { status: "validado" } },
      { ficha_id: "ficha-2", ficha_en_saio: { status: "reprovado" } },
    ];
    await fecharCardSeFichasCompletas("ficha-1");
    expect(updateChamadas).toEqual([{ tarefaId: "tarefa-1", statusFiltro: ["aberta", "em_andamento"] }]);
  });

  it("1 das 2 fichas ainda em rascunho — NÃO fecha", async () => {
    vinculoPorFicha = [{ tarefa_id: "tarefa-1" }];
    irmasPorTarefa["tarefa-1"] = [
      { ficha_id: "ficha-1", ficha_en_saio: { status: "validado" } },
      { ficha_id: "ficha-2", ficha_en_saio: { status: "rascunho" } },
    ];
    await fecharCardSeFichasCompletas("ficha-1");
    expect(updateChamadas).toHaveLength(0);
  });

  it("1 das 2 fichas em em_ensaio (não-terminal) — NÃO fecha", async () => {
    vinculoPorFicha = [{ tarefa_id: "tarefa-1" }];
    irmasPorTarefa["tarefa-1"] = [
      { ficha_id: "ficha-1", ficha_en_saio: { status: "validado" } },
      { ficha_id: "ficha-2", ficha_en_saio: { status: "em_ensaio" } },
    ];
    await fecharCardSeFichasCompletas("ficha-1");
    expect(updateChamadas).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// T-172 f1 — ordem persistente dos cards na coluna
// ---------------------------------------------------------------------------

describe("ordem do kanban (T-172)", () => {
  /** Grava cada método encadeado; `await` direto na chain ou `maybeSingle` resolvem `resultado`. */
  let chamadas: { tabela: string; metodo: string; args: unknown[] }[] = [];
  let resultado: QueryResult = { data: null, error: null };
  let rpcChamadas: { fn: string; args: unknown }[] = [];
  let rpcResultado: QueryResult = { data: null, error: null };

  function buildGravador() {
    return {
      from: (tabela: string) => {
        const chain: Record<string, unknown> = {};
        for (const metodo of ["select", "eq", "is", "in", "or", "order", "update"]) {
          chain[metodo] = (...args: unknown[]) => {
            chamadas.push({ tabela, metodo, args });
            return chain;
          };
        }
        chain.maybeSingle = () => Promise.resolve(resultado);
        chain.then = (ok: (v: QueryResult) => unknown, ko: (e: unknown) => unknown) =>
          Promise.resolve(resultado).then(ok, ko);
        return chain;
      },
      rpc: (fn: string, args: unknown) => {
        rpcChamadas.push({ fn, args });
        return Promise.resolve(rpcResultado);
      },
    };
  }

  const doMetodo = (metodo: string) =>
    chamadas.filter((c) => c.metodo === metodo).map((c) => c.args);

  beforeEach(() => {
    chamadas = [];
    resultado = { data: [], error: null };
    rpcChamadas = [];
    rpcResultado = { data: null, error: null };
    supabaseMock = buildGravador() as unknown as typeof supabaseMock;
  });

  it("listMinhasTarefas ordena por posicao, criado_em e id, todos asc", async () => {
    await listMinhasTarefas();
    expect(doMetodo("order")).toEqual([
      ["posicao", { ascending: true }],
      ["criado_em", { ascending: true }],
      ["id", { ascending: true }],
    ]);
  });

  it("listTarefasObra ordena por posicao, criado_em e id, todos asc", async () => {
    await listTarefasObra("obra-1", { origem: "manual" });
    expect(doMetodo("order")).toEqual([
      ["posicao", { ascending: true }],
      ["criado_em", { ascending: true }],
      ["id", { ascending: true }],
    ]);
  });

  it("updateTarefaStatus com posicao grava status e posição no mesmo update", async () => {
    resultado = { data: { id: "t-1" }, error: null };
    const r = await updateTarefaStatus({
      tarefaId: "t-1",
      de: "em_andamento",
      para: "concluida",
      posicao: 42,
    });
    expect(r).toEqual({ ok: true, id: "t-1" });
    const updates = doMetodo("update");
    expect(updates).toHaveLength(1);
    expect(updates[0][0]).toMatchObject({ status: "concluida", posicao: 42 });
  });

  // T-214 / T-202: o `de` vem do navegador. O update só vale se a tarefa
  // ainda estiver na coluna `de`; senão outra pessoa já a moveu.
  it("updateTarefaStatus só grava se a tarefa ainda estiver na coluna de origem", async () => {
    resultado = { data: { id: "t-1" }, error: null };
    await updateTarefaStatus({ tarefaId: "t-1", de: "aberta", para: "em_andamento" });
    expect(doMetodo("eq")).toContainEqual(["status", "aberta"]);
  });

  it("updateTarefaStatus: tarefa já saiu da coluna de origem => erro que explica", async () => {
    resultado = { data: null, error: null };
    const r = await updateTarefaStatus({ tarefaId: "t-1", de: "aberta", para: "em_andamento" });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/mudou de coluna/);
  });

  it("updateTarefaStatus sem posicao não envia posicao (trigger decide o topo)", async () => {
    resultado = { data: { id: "t-1" }, error: null };
    await updateTarefaStatus({ tarefaId: "t-1", de: "aberta", para: "em_andamento" });
    expect(doMetodo("update")[0][0]).not.toHaveProperty("posicao");
  });

  it("reordenarTarefa atualiza só a posição da tarefa não-excluída", async () => {
    resultado = { data: { id: "t-1" }, error: null };
    const r = await reordenarTarefa({ tarefaId: "t-1", posicao: 98304 });
    expect(r).toEqual({ ok: true, id: "t-1" });
    expect(doMetodo("update")).toEqual([[{ posicao: 98304 }]]);
    expect(doMetodo("eq")).toEqual([["id", "t-1"]]);
    expect(doMetodo("is")).toEqual([["excluido_em", null]]);
  });

  it("reordenarTarefa sem linha devolvida (RLS) => erro", async () => {
    resultado = { data: null, error: null };
    const r = await reordenarTarefa({ tarefaId: "t-1", posicao: 1 });
    expect(r.ok).toBe(false);
  });

  it("reordenarTarefa traduz erro de RLS", async () => {
    resultado = {
      data: null,
      error: { message: 'new row violates row-level security policy for table "tarefa"' },
    };
    const r = await reordenarTarefa({ tarefaId: "t-1", posicao: 1 });
    expect(r).toEqual({
      ok: false,
      error: "Acesso negado (RLS): você não tem permissão para esta tarefa.",
    });
  });

  it("lerPosicoesTarefas lê id/obra/status/posição das não-excluídas pelos ids", async () => {
    const linhas = [{ id: "t-1", obra_id: "o-1", status: "aberta", posicao: 65536 }];
    resultado = { data: linhas, error: null };
    const r = await lerPosicoesTarefas(["t-1", "t-2"]);
    expect(r).toEqual(linhas);
    expect(doMetodo("select")).toEqual([["id, obra_id, status, posicao"]]);
    expect(doMetodo("in")).toEqual([["id", ["t-1", "t-2"]]]);
    expect(doMetodo("is")).toEqual([["excluido_em", null]]);
  });

  it("lerPosicoesTarefas devolve vazio em erro", async () => {
    resultado = { data: null, error: { message: "boom" } };
    expect(await lerPosicoesTarefas(["t-1"])).toEqual([]);
  });

  it("rebalancearColunaTarefa chama a RPC da coluna", async () => {
    await rebalancearColunaTarefa("o-1", "aberta");
    expect(rpcChamadas).toEqual([
      { fn: "tarefa_rebalancear_coluna", args: { p_obra_id: "o-1", p_status: "aberta" } },
    ]);
  });

  it("rebalancearColunaTarefa não lança quando a RPC falha", async () => {
    rpcResultado = { data: null, error: { message: "boom" } };
    await expect(rebalancearColunaTarefa("o-1", "aberta")).resolves.toBeUndefined();
  });
});

// formatNcNumero saiu na T-214 B-03: o número nasce no banco (0114) e os
// casos (sequência, zeros, idempotência) estão na suíte RLS, C265/C266.
