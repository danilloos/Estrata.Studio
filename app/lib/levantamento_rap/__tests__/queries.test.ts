import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  eq: () => Chain;
  order: () => Chain;
  in: () => Chain;
  single: () => Promise<QueryResult>;
  maybeSingle: () => Promise<QueryResult>;
  insert: () => Chain & { select: () => Chain };
  select: (cols?: unknown) => Chain;
}

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    eq: () => makeChain(result),
    order: () => makeChain(result),
    in: () => makeChain(result),
    select: () => makeChain(result),
    single: () => Promise.resolve(result),
    maybeSingle: () => Promise.resolve(result),
    insert: () => makeChain(result),
  };
  return chain;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => {
      const result = fromResults[table] ?? { data: null, error: null };
      const chain = makeChain(result);
      const insertChain = {
        ...makeChain(result),
        select: () => makeChain(result),
        single: () => Promise.resolve(result),
      };
      return { ...chain, insert: () => insertChain };
    },
    storage: {
      from: () => ({
        upload: vi.fn().mockResolvedValue({ error: null }),
        createSignedUrls: vi.fn().mockResolvedValue({ data: [], error: null }),
      }),
    },
  };
}

let supabaseMock: ReturnType<typeof buildSupabase>;
const requireUserMock = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => supabaseMock,
}));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => requireUserMock(),
}));

import { createLevantamento, attachLevantamentoFoto } from "../queries";

const OBRA_ID = "obra-1";
const PILHA_ID = "pilha-1";
const TENANT_ID = "tenant-1";

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: "user-1" });
  supabaseMock = buildSupabase({});
});

function buildPayload(overrides: Record<string, unknown> = {}) {
  return {
    pilha_id: PILHA_ID,
    obra_id: OBRA_ID,
    data: "2026-09-07",
    volume_m3: 850,
    forma_levantamento: "topografia" as const,
    contaminacao: "limpo" as const,
    observacao: null,
    ...overrides,
  };
}

describe("createLevantamento", () => {
  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({ app_user: { data: null, error: null } });
    const result = await createLevantamento(buildPayload());
    expect(result.error).toBeTruthy();
    expect(result.id).toBeUndefined();
  });

  it("insere com sucesso e retorna o id", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      levantamento_rap: { data: { id: "levant-1" }, error: null },
    });
    const result = await createLevantamento(buildPayload());
    expect(result.id).toBe("levant-1");
    expect(result.error).toBeUndefined();
  });

  it("traduz violação de RLS", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      levantamento_rap: {
        data: null,
        error: { message: "new row violates row-level security policy" },
      },
    });
    const result = await createLevantamento(buildPayload());
    expect(result.error).toMatch(/Acesso negado/);
  });

  it("erro genérico do banco cai no fallback amigável", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      levantamento_rap: { data: null, error: { message: "connection refused" } },
    });
    const result = await createLevantamento(buildPayload());
    expect(result.error).toMatch(/Falha ao salvar o levantamento/);
  });
});

describe("fotos (wrappers sobre lib/anexo/queries)", () => {
  it("attachLevantamentoFoto propaga id em sucesso", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      anexo: { data: { id: "anexo-1" }, error: null },
    });
    const file = new File(["fake"], "foto.jpg", { type: "image/jpeg" });
    const result = await attachLevantamentoFoto({
      levantamentoId: "levant-1",
      obraId: OBRA_ID,
      file,
    });
    expect(result.id).toBe("anexo-1");
  });
});
