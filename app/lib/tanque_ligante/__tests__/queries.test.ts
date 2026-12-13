import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  eq: () => Chain;
  order: () => Chain;
  update: () => Chain;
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
    update: () => makeChain(result),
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

import {
  listTanquesByUsina,
  listTanquesForSelect,
  createTanqueLigante,
  desativarTanqueLigante,
} from "../queries";

const OBRA_ID = "obra-1";
const USINA_ID = "usina-1";
const LIGANTE_ID = "ligante-1";
const TENANT_ID = "tenant-1";

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: "user-1" });
  supabaseMock = buildSupabase({});
});

describe("listTanquesByUsina", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      vw_estoque_tanque_saldo: { data: null, error: { message: "boom" } },
    });
    expect(await listTanquesByUsina(USINA_ID)).toEqual([]);
  });

  it("mapeia linhas da view, convertendo numeric strings pra number", async () => {
    supabaseMock = buildSupabase({
      vw_estoque_tanque_saldo: {
        data: [
          {
            tanque_id: "t-1",
            usina_id: USINA_ID,
            usina_nome: "Usina Central",
            codigo: "TQ-01",
            ligante_id: LIGANTE_ID,
            ligante_nome: "CAP 50/70",
            ligante_codigo: "COT.LIG.003",
            capacidade_m3: "50.00",
            densidade_estoque_kgm3: "1020.00",
            ativo: true,
            saldo_t: "18.000",
            nivel_m3: "17.6470588235294118",
          },
        ],
        error: null,
      },
    });
    const rows = await listTanquesByUsina(USINA_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0].capacidade_m3).toBe(50);
    expect(rows[0].saldo_t).toBe(18);
    expect(rows[0].nivel_m3).toBeCloseTo(17.647, 2);
  });

  it("preserva nivel_m3 null (sem densidade configurada)", async () => {
    supabaseMock = buildSupabase({
      vw_estoque_tanque_saldo: {
        data: [
          {
            tanque_id: "t-1",
            usina_id: USINA_ID,
            usina_nome: "Usina Central",
            codigo: "TQ-01",
            ligante_id: LIGANTE_ID,
            ligante_nome: "CAP 50/70",
            ligante_codigo: "COT.LIG.003",
            capacidade_m3: "50.00",
            densidade_estoque_kgm3: null,
            ativo: true,
            saldo_t: "18.000",
            nivel_m3: null,
          },
        ],
        error: null,
      },
    });
    const [row] = await listTanquesByUsina(USINA_ID);
    expect(row.densidade_estoque_kgm3).toBeNull();
    expect(row.nivel_m3).toBeNull();
  });
});

describe("listTanquesForSelect", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      tanque_ligante: { data: null, error: { message: "boom" } },
    });
    expect(await listTanquesForSelect(OBRA_ID)).toEqual([]);
  });

  it("retorna as options", async () => {
    supabaseMock = buildSupabase({
      tanque_ligante: {
        data: [{ id: "t-1", codigo: "TQ-01", usina_id: USINA_ID, ligante_id: LIGANTE_ID }],
        error: null,
      },
    });
    const rows = await listTanquesForSelect(OBRA_ID);
    expect(rows).toEqual([
      { id: "t-1", codigo: "TQ-01", usina_id: USINA_ID, ligante_id: LIGANTE_ID },
    ]);
  });
});

describe("createTanqueLigante", () => {
  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({ app_user: { data: null, error: { message: "any" } } });
    const result = await createTanqueLigante({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      codigo: "TQ-01",
      capacidade_m3: 50,
      densidade_estoque_kgm3: null,
      observacao: null,
    });
    expect(result.error).toBeTruthy();
  });

  it("insere com sucesso", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      tanque_ligante: { data: { id: "tanque-1" }, error: null },
    });
    const result = await createTanqueLigante({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      codigo: "TQ-01",
      capacidade_m3: 50,
      densidade_estoque_kgm3: 1020,
      observacao: null,
    });
    expect(result.id).toBe("tanque-1");
  });

  it("traduz erro de código duplicado", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      tanque_ligante: {
        data: null,
        error: { message: 'duplicate key value violates unique constraint "tanque_ligante_usina_id_codigo_key"' },
      },
    });
    const result = await createTanqueLigante({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      codigo: "TQ-01",
      capacidade_m3: 50,
      densidade_estoque_kgm3: null,
      observacao: null,
    });
    expect(result.error).toContain("Já existe um tanque com este código");
  });

  it("traduz erro de RLS", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      tanque_ligante: { data: null, error: { message: "violates row-level security policy" } },
    });
    const result = await createTanqueLigante({
      obra_id: OBRA_ID,
      usina_id: USINA_ID,
      ligante_id: LIGANTE_ID,
      codigo: "TQ-01",
      capacidade_m3: 50,
      densidade_estoque_kgm3: null,
      observacao: null,
    });
    expect(result.error).toContain("Acesso negado");
  });
});

describe("desativarTanqueLigante", () => {
  it("retorna ok quando o update funciona", async () => {
    supabaseMock = buildSupabase({
      tanque_ligante: { data: null, error: null },
    });
    const result = await desativarTanqueLigante("tanque-1");
    expect(result.ok).toBe(true);
  });

  it("retorna erro traduzido quando o update falha", async () => {
    supabaseMock = buildSupabase({
      tanque_ligante: { data: null, error: { message: "violates row-level security policy" } },
    });
    const result = await desativarTanqueLigante("tanque-1");
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Acesso negado");
  });
});
