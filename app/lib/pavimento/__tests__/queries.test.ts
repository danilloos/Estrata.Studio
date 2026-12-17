import { describe, it, expect, vi, beforeEach } from "vitest";

// Mock table-aware — mesmo padrão de lib/trecho/__tests__/queries.test.ts.
type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  eq: () => Chain;
  in: () => Chain;
  order: () => Chain;
  maybeSingle: () => Promise<QueryResult>;
  single: () => Promise<QueryResult>;
  insert: () => Chain & { select: () => Chain };
  delete: () => Chain;
  update: () => Chain;
  select: (cols?: unknown) => Chain;
}

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    eq: () => makeChain(result),
    in: () => makeChain(result),
    order: () => makeChain(result),
    select: () => makeChain(result),
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
    insert: () => makeChain(result),
    delete: () => makeChain(result),
    update: () => makeChain(result),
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
      return {
        ...chain,
        insert: () => insertChain,
      };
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
  listCamadaTipos,
  listCamadaTiposAdmin,
  createCamadaTipo,
  updateCamadaTipo,
  listDimensionamentos,
  getDimensionamentoById,
  createDimensionamento,
  updateDimensionamento,
} from "../queries";
import type { PavimentoDimensionamentoFormValues } from "../schema";

const OBRA_ID = "00000000-0000-0000-0000-000000000001";
const TRECHO_ID = "11111111-1111-1111-1111-111111111111";
const DIM_ID = "22222222-2222-2222-2222-222222222222";
const TIPO_ID = "33333333-3333-3333-3333-333333333333";
const USER_ID = "77777777-7777-7777-7777-777777777777";
const TENANT_ID = "88888888-8888-8888-8888-888888888888";

const trechoPayload = {
  rodovia: "BR-116",
  km_inicial: 100,
  km_final: 100.5,
  sentido: "crescente" as const,
  pista: "principal" as const,
  faixa: "faixa_1" as const,
  latitude: -23.5,
  longitude: -46.6,
  geom: { type: "Point" as const, coordinates: [-46.6, -23.5] as [number, number] },
  obra_id: OBRA_ID,
};

const dimensionamentoValues: PavimentoDimensionamentoFormValues = {
  rodovia: "BR-116",
  km_inicial: 100,
  km_final: 100.5,
  sentido: "crescente",
  pista: "principal",
  faixa: "faixa_1",
  latitude: -23.5,
  longitude: -46.6,
  numero_n: 1_500_000,
  numero_referencia: "Prancha 42/A",
  projetista_nome: "Eng. Fulana",
  observacao: undefined,
  ativo: true,
  camadas: [{ tipo_id: TIPO_ID, espessura_cm: 20 }],
};

const camadasInsert = [{ tipo_id: TIPO_ID, espessura_cm: 20, ordem: 0 }];

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
});

describe("listCamadaTipos", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      pavimento_camada_tipo: { data: null, error: { message: "boom" } },
    });
    expect(await listCamadaTipos()).toEqual([]);
  });

  it("retorna as linhas do catálogo", async () => {
    supabaseMock = buildSupabase({
      pavimento_camada_tipo: {
        data: [{ id: TIPO_ID, grupo: "estrutura_pavimento", nome: "Sub-Base", ordem: 1, ativo: true }],
        error: null,
      },
    });
    const rows = await listCamadaTipos();
    expect(rows).toHaveLength(1);
    expect(rows[0].nome).toBe("Sub-Base");
  });
});

describe("listCamadaTiposAdmin", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      pavimento_camada_tipo: { data: null, error: { message: "boom" } },
    });
    expect(await listCamadaTiposAdmin()).toEqual([]);
  });
});

describe("createCamadaTipo", () => {
  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({ app_user: { data: null, error: { message: "any" } } });
    const result = await createCamadaTipo({ grupo: "estrutura_pavimento", nome: "X", ordem: 0, ativo: true });
    expect(result.error).toBeTruthy();
  });

  it("insere com sucesso", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      pavimento_camada_tipo: { data: { id: TIPO_ID }, error: null },
    });
    const result = await createCamadaTipo({ grupo: "estrutura_pavimento", nome: "X", ordem: 0, ativo: true });
    expect(result.id).toBe(TIPO_ID);
  });

  it("traduz unique violation", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      pavimento_camada_tipo: { data: null, error: { message: "violates unique constraint" } },
    });
    const result = await createCamadaTipo({ grupo: "estrutura_pavimento", nome: "X", ordem: 0, ativo: true });
    expect(result.error).toContain("Já existe");
  });
});

describe("updateCamadaTipo", () => {
  it("retorna ok em sucesso", async () => {
    supabaseMock = buildSupabase({ pavimento_camada_tipo: { data: null, error: null } });
    const result = await updateCamadaTipo(TIPO_ID, { grupo: "estrutura_pavimento", nome: "X", ordem: 0, ativo: false });
    expect(result.ok).toBe(true);
  });

  it("traduz erro de RLS", async () => {
    supabaseMock = buildSupabase({
      pavimento_camada_tipo: { data: null, error: { message: "violates row-level security policy" } },
    });
    const result = await updateCamadaTipo(TIPO_ID, { grupo: "estrutura_pavimento", nome: "X", ordem: 0, ativo: false });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Acesso negado");
  });
});

describe("listDimensionamentos", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({
      pavimento_dimensionamento: { data: null, error: { message: "boom" } },
    });
    expect(await listDimensionamentos(OBRA_ID)).toEqual([]);
  });

  it("retorna [] quando não há registros (sem 2ª query de count)", async () => {
    supabaseMock = buildSupabase({
      pavimento_dimensionamento: { data: [], error: null },
    });
    expect(await listDimensionamentos(OBRA_ID)).toEqual([]);
  });

  it("faixa numerada: sem trecho ou trecho sem faixa fica sem faixa (não vira Faixa 1); valor antigo é convertido", async () => {
    const dim = { numero_n: "1", numero_referencia: "P", projetista_nome: "Eng.", ativo: true, criado_em: "2026-08-21T00:00:00Z" };
    const trecho = { rodovia: "BR-999", km_inicial: "1", km_final: "2", sentido: "crescente", pista: "principal" };
    supabaseMock = buildSupabase({
      pavimento_dimensionamento: {
        data: [
          { ...dim, id: "d-1", trecho: null },
          { ...dim, id: "d-2", trecho: { ...trecho, faixa: null } },
          { ...dim, id: "d-3", trecho: { ...trecho, faixa: "faixa_a" } },
        ],
        error: null,
      },
      pavimento_camada: { data: [], error: null },
    });
    const rows = await listDimensionamentos(OBRA_ID);
    expect(rows.map((r) => r.faixa)).toEqual([null, null, "faixa_1"]);
  });

  it("mapeia trecho embutido + conta camadas por dimensionamento", async () => {
    supabaseMock = buildSupabase({
      pavimento_dimensionamento: {
        data: [
          {
            id: DIM_ID,
            numero_n: "1500000",
            numero_referencia: "Prancha 42/A",
            projetista_nome: "Eng. Fulana",
            ativo: true,
            criado_em: "2026-08-21T00:00:00Z",
            trecho: {
              rodovia: "BR-116",
              km_inicial: "100",
              km_final: "100.5",
              sentido: "crescente",
              pista: "principal",
              faixa: "faixa_1",
            },
          },
        ],
        error: null,
      },
      pavimento_camada: {
        data: [{ dimensionamento_id: DIM_ID }, { dimensionamento_id: DIM_ID }],
        error: null,
      },
    });

    const rows = await listDimensionamentos(OBRA_ID);
    expect(rows).toHaveLength(1);
    expect(rows[0].rodovia).toBe("BR-116");
    expect(rows[0].numero_n).toBe(1_500_000);
    expect(rows[0].camadas_count).toBe(2);
  });
});

describe("getDimensionamentoById", () => {
  it("retorna null quando não encontrado", async () => {
    supabaseMock = buildSupabase({
      pavimento_dimensionamento: { data: null, error: null },
    });
    expect(await getDimensionamentoById(DIM_ID)).toBeNull();
  });

  it("monta detalhe com camadas ordenadas", async () => {
    supabaseMock = buildSupabase({
      pavimento_dimensionamento: {
        data: {
          id: DIM_ID,
          numero_n: "1500000",
          numero_referencia: "Prancha 42/A",
          projetista_nome: "Eng. Fulana",
          observacao: null,
          ativo: true,
          criado_em: "2026-08-21T00:00:00Z",
          trecho_id: TRECHO_ID,
          trecho: {
            rodovia: "BR-116",
            km_inicial: "100",
            km_final: "100.5",
            sentido: "crescente",
            pista: "principal",
            faixa: "faixa_1",
            latitude: "-23.5",
            longitude: "-46.6",
          },
        },
        error: null,
      },
      pavimento_camada: {
        data: [
          { id: "a1", tipo_id: TIPO_ID, espessura_cm: "20", ordem: 0, tipo: { nome: "Sub-Base", grupo: "estrutura_pavimento" } },
        ],
        error: null,
      },
    });

    const detalhe = await getDimensionamentoById(DIM_ID);
    expect(detalhe).not.toBeNull();
    expect(detalhe?.trecho_id).toBe(TRECHO_ID);
    expect(detalhe?.camadas).toHaveLength(1);
    expect(detalhe?.camadas[0].tipo_nome).toBe("Sub-Base");
    expect(detalhe?.numero_n).toBe(1_500_000);
  });
});

describe("createDimensionamento", () => {
  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({ app_user: { data: null, error: { message: "any" } } });
    const result = await createDimensionamento(OBRA_ID, trechoPayload, dimensionamentoValues, camadasInsert);
    expect(result.error).toBeTruthy();
    expect(result.id).toBeUndefined();
  });

  it("faz 3 inserts sequenciais (trecho → dimensionamento → camadas) com sucesso", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: { id: TRECHO_ID }, error: null },
      pavimento_dimensionamento: { data: { id: DIM_ID }, error: null },
      pavimento_camada: { data: null, error: null },
    });
    const result = await createDimensionamento(OBRA_ID, trechoPayload, dimensionamentoValues, camadasInsert);
    expect(result.id).toBe(DIM_ID);
    expect(result.error).toBeUndefined();
  });

  it("retorna error quando 1º insert (trecho) falha", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: null, error: { message: "RLS denied" } },
    });
    const result = await createDimensionamento(OBRA_ID, trechoPayload, dimensionamentoValues, camadasInsert);
    expect(result.error).toBeTruthy();
    expect(result.id).toBeUndefined();
  });

  it("retorna error quando 2º insert (dimensionamento) falha", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: { id: TRECHO_ID }, error: null },
      pavimento_dimensionamento: { data: null, error: { message: "violates check constraint" } },
    });
    const result = await createDimensionamento(OBRA_ID, trechoPayload, dimensionamentoValues, camadasInsert);
    expect(result.error).toBeTruthy();
    expect(result.id).toBeUndefined();
  });

  it("dimensionamento criado mas 3º insert (camadas) falha — retorna id + aviso, não desfaz", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: { id: TRECHO_ID }, error: null },
      pavimento_dimensionamento: { data: { id: DIM_ID }, error: null },
      pavimento_camada: { data: null, error: { message: "boom" } },
    });
    const result = await createDimensionamento(OBRA_ID, trechoPayload, dimensionamentoValues, camadasInsert);
    expect(result.id).toBe(DIM_ID);
    expect(result.error).toBeTruthy();
  });
});

describe("updateDimensionamento", () => {
  it("atualiza trecho + mestre + substitui camadas", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: null, error: null },
      pavimento_dimensionamento: { data: null, error: null },
      pavimento_camada: { data: null, error: null },
    });
    const result = await updateDimensionamento(
      DIM_ID,
      OBRA_ID,
      TRECHO_ID,
      trechoPayload,
      dimensionamentoValues,
      camadasInsert
    );
    expect(result.ok).toBe(true);
  });

  it("retorna error quando update do trecho falha", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: null, error: { message: "violates row-level security policy" } },
    });
    const result = await updateDimensionamento(
      DIM_ID,
      OBRA_ID,
      TRECHO_ID,
      trechoPayload,
      dimensionamentoValues,
      camadasInsert
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Acesso negado");
  });

  it("retorna error quando update do mestre falha", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      trecho: { data: null, error: null },
      pavimento_dimensionamento: { data: null, error: { message: "boom" } },
    });
    const result = await updateDimensionamento(
      DIM_ID,
      OBRA_ID,
      TRECHO_ID,
      trechoPayload,
      dimensionamentoValues,
      camadasInsert
    );
    expect(result.ok).toBe(false);
  });
});
