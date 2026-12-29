import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };

const insertCalls: { table: string; payload: unknown }[] = [];
const updateCalls: { table: string; payload: unknown }[] = [];
const deleteCalls: { table: string; unknown: true }[] = [];

function makeChain(
  table: string,
  result: QueryResult
): PromiseLike<QueryResult> & Record<string, unknown> {
  const chain: Record<string, unknown> = {
    eq: () => chain,
    neq: () => chain,
    in: () => chain,
    order: () => chain,
    select: () => chain,
    insert: (payload: unknown) => {
      insertCalls.push({ table, payload });
      return chain;
    },
    update: (payload: unknown) => {
      updateCalls.push({ table, payload });
      return chain;
    },
    delete: () => {
      deleteCalls.push({ table, unknown: true });
      return chain;
    },
    single: () => chain,
    maybeSingle: () => chain,
    then: (resolve: (v: QueryResult) => void) => Promise.resolve(result).then(resolve),
  };
  return chain as PromiseLike<QueryResult> & Record<string, unknown>;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => makeChain(table, fromResults[table] ?? { data: null, error: null }),
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));

const requireUserMock = vi.fn();
const obraContextMock = vi.fn();
vi.mock("@/lib/auth", () => ({
  requireUser: () => requireUserMock(),
  getActiveObraContext: () => obraContextMock(),
}));

import {
  listDosagens,
  getDosagemById,
  createDosagem,
  updateDosagem,
} from "../queries";
import { DOSAGEM_FORM_SCHEMA } from "../schema";

// --- Fixtures -------------------------------------------------------------

const PROJETO_ID = "proj-1";
const TENANT_ID = "tenant-1";
const USER_ID = "user-1";
const DOSAGEM_ID = "dos-1";
const LIGANTE_ID = "00000000-0000-0000-0000-0000000000a1";
const MATERIAL_ID = "00000000-0000-0000-0000-0000000000b2";

function formValues(overrides: Record<string, unknown> = {}) {
  return DOSAGEM_FORM_SCHEMA.parse({
    numero: "DOS-2026-001",
    tipo_ligante: "CAP 50/70",
    componentes: [
      { classe: "CAP", ligante_id: LIGANTE_ID, percentual: 5.5 },
      { classe: "AGREGADO", material_petreo_id: MATERIAL_ID, percentual: 94.5 },
    ],
    ...overrides,
  });
}

const dosagemRowFixture = {
  id: DOSAGEM_ID,
  numero: "DOS-2026-001",
  tipo_ligante: "CAP 50/70",
  faixa: "B",
  teor_ligante_alvo: 5.5,
  teor_rap_alvo: 0,
  temperatura_alvo: 150,
  mistura_tipo: "cbuq_tradicional",
  status: "rascunho",
  ativo: true,
  criado_em: "2026-08-30T10:00:00Z",
};

const componentesRowFixture = [
  {
    id: "c1",
    classe: "CAP",
    ligante_id: LIGANTE_ID,
    material_petreo_id: null,
    percentual: 5.5,
    origem_id: null,
    ordem: 1,
  },
  {
    id: "c2",
    classe: "AGREGADO",
    ligante_id: null,
    material_petreo_id: MATERIAL_ID,
    percentual: 94.5,
    origem_id: null,
    ordem: 2,
  },
];

beforeEach(() => {
  insertCalls.length = 0;
  updateCalls.length = 0;
  deleteCalls.length = 0;
  requireUserMock.mockResolvedValue({ id: USER_ID });
  obraContextMock.mockResolvedValue({ projetoId: PROJETO_ID });
  supabaseMock = buildSupabase({});
});

// --- listDosagens ---------------------------------------------------------

describe("listDosagens", () => {
  it("retorna [] quando não há projeto ativo (sem cookie de obra)", async () => {
    obraContextMock.mockResolvedValue({ projetoId: null });
    expect(await listDosagens()).toEqual([]);
  });

  it("retorna [] quando supabase devolve erro", async () => {
    supabaseMock = buildSupabase({
      projeto_dosagem: { data: null, error: { message: "RLS denied" } },
    });
    expect(await listDosagens()).toEqual([]);
  });

  it("retorna rows com teores do trigger", async () => {
    supabaseMock = buildSupabase({
      projeto_dosagem: { data: [dosagemRowFixture], error: null },
    });
    const rows = await listDosagens();
    expect(rows).toHaveLength(1);
    expect(rows[0].numero).toBe("DOS-2026-001");
    expect(rows[0].teor_ligante_alvo).toBe(5.5);
    expect(rows[0].status).toBe("rascunho");
  });
});

// --- getDosagemById -------------------------------------------------------

describe("getDosagemById", () => {
  it("retorna null quando dosagem não existe (RLS filtrou)", async () => {
    supabaseMock = buildSupabase({
      projeto_dosagem: { data: null, error: null },
    });
    expect(await getDosagemById(DOSAGEM_ID)).toBeNull();
  });

  it("retorna mestre + componentes ordenados", async () => {
    supabaseMock = buildSupabase({
      projeto_dosagem: { data: dosagemRowFixture, error: null },
      projeto_dosagem_componente: { data: componentesRowFixture, error: null },
    });
    const d = await getDosagemById(DOSAGEM_ID);
    expect(d).not.toBeNull();
    expect(d!.id).toBe(DOSAGEM_ID);
    expect(d!.componentes).toHaveLength(2);
    expect(d!.componentes[0].classe).toBe("CAP");
    expect(d!.componentes[1].ordem).toBe(2);
  });

  it("retorna null quando query de componentes falha", async () => {
    supabaseMock = buildSupabase({
      projeto_dosagem: { data: dosagemRowFixture, error: null },
      projeto_dosagem_componente: { data: null, error: { message: "boom" } },
    });
    expect(await getDosagemById(DOSAGEM_ID)).toBeNull();
  });
});

// --- createDosagem --------------------------------------------------------

describe("createDosagem", () => {
  it("insere mestre + componentes com tenant/projeto/ordem e retorna id", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      projeto_dosagem: { data: { id: DOSAGEM_ID }, error: null },
      projeto_dosagem_componente: { data: null, error: null },
    });
    const result = await createDosagem(formValues());
    expect(result).toEqual({ id: DOSAGEM_ID });

    expect(insertCalls).toContainEqual({
      table: "projeto_dosagem",
      payload: expect.objectContaining({
        tenant_id: TENANT_ID,
        project_id: PROJETO_ID,
        numero: "DOS-2026-001",
        tipo_ligante: "CAP 50/70",
        ativo: true,
        criado_por: USER_ID,
      }),
    });
    const compInsert = insertCalls.find(
      (c) => c.table === "projeto_dosagem_componente"
    );
    expect(compInsert).toBeDefined();
    const rows = compInsert!.payload as Record<string, unknown>[];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(
      expect.objectContaining({
        tenant_id: TENANT_ID,
        dosagem_id: DOSAGEM_ID,
        classe: "CAP",
        ligante_id: LIGANTE_ID,
        material_petreo_id: null,
        ordem: 1,
      })
    );
  });

  it("sem tenant resolvido → erro de sessão, sem insert", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: null, error: null },
    });
    const result = await createDosagem(formValues());
    expect(result.id).toBeUndefined();
    expect(result.error).toContain("sessão");
    expect(insertCalls).toHaveLength(0);
  });

  it("traduz violação de RLS para mensagem de permissão", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      projeto_dosagem: {
        data: null,
        error: { message: 'new row violates row-level security policy for table "projeto_dosagem"' },
      },
    });
    const result = await createDosagem(formValues());
    expect(result.error).toContain("Acesso negado");
  });

  it("traduz duplicidade de numero para mensagem específica", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      projeto_dosagem: {
        data: null,
        error: { message: 'duplicate key value violates unique constraint "uq_dosagem_projeto_numero"' },
      },
    });
    const result = await createDosagem(formValues());
    expect(result.error).toContain("número");
  });

  it("erro no insert de componentes aborta com mensagem", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      projeto_dosagem: { data: { id: DOSAGEM_ID }, error: null },
      projeto_dosagem_componente: {
        data: null,
        error: { message: "check constraint violated" },
      },
    });
    const result = await createDosagem(formValues());
    expect(result.error).toContain("componentes");
  });
});

// --- updateDosagem --------------------------------------------------------

describe("updateDosagem", () => {
  it("atualiza mestre, apaga e reinsere componentes (estratégia replace)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      projeto_dosagem: { data: null, error: null },
      projeto_dosagem_componente: { data: null, error: null },
    });
    const result = await updateDosagem(DOSAGEM_ID, formValues({ numero: "DOS-2026-002" }));
    expect(result).toEqual({ ok: true });

    expect(updateCalls).toContainEqual({
      table: "projeto_dosagem",
      payload: expect.objectContaining({ numero: "DOS-2026-002", tipo_ligante: "CAP 50/70" }),
    });
    expect(deleteCalls).toContainEqual({
      table: "projeto_dosagem_componente",
      unknown: true,
    });
    const compInsert = insertCalls.find(
      (c) => c.table === "projeto_dosagem_componente"
    );
    expect(compInsert).toBeDefined();
    expect((compInsert!.payload as Record<string, unknown>[])[0].dosagem_id).toBe(DOSAGEM_ID);
  });

  it("erro no update do mestre aborta antes de mexer nos componentes", async () => {
    supabaseMock = buildSupabase({
      projeto_dosagem: { data: null, error: { message: "RLS denied" } },
    });
    const result = await updateDosagem(DOSAGEM_ID, formValues());
    expect(result).toEqual({ ok: false, error: expect.any(String) });
    expect(deleteCalls).toHaveLength(0);
    expect(insertCalls).toHaveLength(0);
  });
});

// --- T-245: curva granulométrica de projeto ----------------------------------

const CURVA = { "3_8": 80, "4": 60, "200": 6 };

describe("T-245 — curva no traço", () => {
  it("getDosagemById devolve a curva por peneira (passante)", async () => {
    supabaseMock = buildSupabase({
      projeto_dosagem: { data: dosagemRowFixture, error: null },
      projeto_dosagem_componente: { data: componentesRowFixture, error: null },
      projeto_dosagem_curva: {
        data: [{ peneira: "4", passante_pct: "60.00" }, { peneira: "3_8", passante_pct: 80 }],
        error: null,
      },
    });
    const d = await getDosagemById(DOSAGEM_ID);
    expect(d!.curva).toEqual({ "3_8": 80, "4": 60 });
  });

  it("getDosagemById sem curva devolve {}", async () => {
    supabaseMock = buildSupabase({
      projeto_dosagem: { data: dosagemRowFixture, error: null },
      projeto_dosagem_componente: { data: componentesRowFixture, error: null },
    });
    expect((await getDosagemById(DOSAGEM_ID))!.curva).toEqual({});
  });

  it("getDosagemById: erro ao ler a curva não vira curva vazia em silêncio (retorna null)", async () => {
    supabaseMock = buildSupabase({
      projeto_dosagem: { data: dosagemRowFixture, error: null },
      projeto_dosagem_componente: { data: componentesRowFixture, error: null },
      projeto_dosagem_curva: { data: null, error: { message: "boom" } },
    });
    expect(await getDosagemById(DOSAGEM_ID)).toBeNull();
  });

  it("createDosagem grava as linhas da curva com tenant e dosagem", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      projeto_dosagem: { data: { id: DOSAGEM_ID }, error: null },
      projeto_dosagem_componente: { data: null, error: null },
      projeto_dosagem_curva: { data: null, error: null },
    });
    expect(await createDosagem(formValues({ curva: CURVA }))).toEqual({ id: DOSAGEM_ID });
    const ins = insertCalls.find((c) => c.table === "projeto_dosagem_curva");
    expect(ins).toBeDefined();
    expect(ins!.payload).toEqual([
      { tenant_id: TENANT_ID, dosagem_id: DOSAGEM_ID, peneira: "3_8", passante_pct: 80 },
      { tenant_id: TENANT_ID, dosagem_id: DOSAGEM_ID, peneira: "4", passante_pct: 60 },
      { tenant_id: TENANT_ID, dosagem_id: DOSAGEM_ID, peneira: "200", passante_pct: 6 },
    ]);
  });

  it("createDosagem sem curva não toca na tabela da curva", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      projeto_dosagem: { data: { id: DOSAGEM_ID }, error: null },
      projeto_dosagem_componente: { data: null, error: null },
    });
    await createDosagem(formValues());
    expect(insertCalls.find((c) => c.table === "projeto_dosagem_curva")).toBeUndefined();
  });

  it("updateDosagem substitui a curva (apaga e reinsere) e apaga tudo quando a curva vem vazia", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      projeto_dosagem: { data: null, error: null },
      projeto_dosagem_componente: { data: null, error: null },
      projeto_dosagem_curva: { data: null, error: null },
    });
    expect(await updateDosagem(DOSAGEM_ID, formValues({ curva: CURVA }))).toEqual({ ok: true });
    expect(deleteCalls).toContainEqual({ table: "projeto_dosagem_curva", unknown: true });
    expect((insertCalls.find((c) => c.table === "projeto_dosagem_curva")!.payload as unknown[]).length).toBe(3);

    insertCalls.length = 0;
    deleteCalls.length = 0;
    await updateDosagem(DOSAGEM_ID, formValues());
    expect(deleteCalls).toContainEqual({ table: "projeto_dosagem_curva", unknown: true });
    expect(insertCalls.find((c) => c.table === "projeto_dosagem_curva")).toBeUndefined();
  });

  it("updateDosagem: erro ao gravar a curva aborta com mensagem", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      projeto_dosagem: { data: null, error: null },
      projeto_dosagem_componente: { data: null, error: null },
      projeto_dosagem_curva: { data: null, error: { message: "boom" } },
    });
    const r = await updateDosagem(DOSAGEM_ID, formValues({ curva: CURVA }));
    expect(r).toEqual({ ok: false, error: "Falha ao salvar a curva granulométrica de projeto." });
  });
});
