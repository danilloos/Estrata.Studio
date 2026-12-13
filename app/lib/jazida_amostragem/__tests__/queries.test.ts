import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  eq: () => Chain;
  is: () => Chain;
  in: () => Chain;
  order: () => Chain;
  select: (cols?: unknown) => Chain;
  single: () => Promise<QueryResult>;
  maybeSingle: () => Promise<QueryResult>;
  update: () => Chain;
}

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    eq: () => makeChain(result),
    is: () => makeChain(result),
    in: () => makeChain(result),
    order: () => makeChain(result),
    select: () => makeChain(result),
    single: () => Promise.resolve(result),
    maybeSingle: () => Promise.resolve(result),
    update: () => makeChain(result),
  };
  return chain;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => {
      const result = fromResults[table] ?? { data: null, error: null };
      const chain = makeChain(result);
      const insertChain = { ...makeChain(result), select: () => makeChain(result) };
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
  createMalhaComPontos,
  listMalhasByJazida,
  createAmostra,
  listAmostrasByJazida,
  descartarAmostra,
} from "../queries";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const JAZIDA_ID = "33333333-3333-3333-3333-333333333333";
const MALHA_ID = "44444444-4444-4444-4444-444444444444";
const CAMADA_ID = "55555555-5555-5555-5555-555555555555";
const AMOSTRA_ID = "66666666-6666-6666-6666-666666666666";

describe("T-126 jazida_amostragem/queries", () => {
  beforeEach(() => {
    requireUserMock.mockReset();
    requireUserMock.mockResolvedValue({ id: USER_ID });
  });

  describe("createMalhaComPontos", () => {
    it("erra sem tenant resolvido", async () => {
      supabaseMock = buildSupabase({ app_user: { data: null, error: null } });

      const result = await createMalhaComPontos({
        jazida_id: JAZIDA_ID,
        codigo_base: "M1",
        latitude: -19.9,
        longitude: -44.1,
        raio_m: 30,
      });

      expect(result.error).toBeTruthy();
    });

    it("cria a malha e os 5 pontos (centro+4), retorna malhaId + 5 ids", async () => {
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        jazida_malha: { data: { id: MALHA_ID }, error: null },
        ponto_coleta: { data: { id: "ponto-x" }, error: null },
      });

      const result = await createMalhaComPontos({
        jazida_id: JAZIDA_ID,
        codigo_base: "M1",
        latitude: -19.9,
        longitude: -44.1,
        raio_m: 30,
      });

      expect(result.malhaId).toBe(MALHA_ID);
      expect(result.pontoIds).toHaveLength(5);
      expect(result.error).toBeUndefined();
    });

    it("propaga erro se a criação da malha falhar", async () => {
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        jazida_malha: { data: null, error: { message: "boom" } },
      });

      const result = await createMalhaComPontos({
        jazida_id: JAZIDA_ID,
        codigo_base: "M1",
        latitude: -19.9,
        longitude: -44.1,
        raio_m: 30,
      });

      expect(result.error).toBeTruthy();
      expect(result.malhaId).toBeUndefined();
    });
  });

  describe("listMalhasByJazida", () => {
    it("retorna array vazio em erro, sem lançar", async () => {
      supabaseMock = buildSupabase({ jazida_malha: { data: null, error: { message: "boom" } } });
      await expect(listMalhasByJazida(JAZIDA_ID)).resolves.toEqual([]);
    });

    it("retorna as malhas da jazida", async () => {
      supabaseMock = buildSupabase({
        jazida_malha: { data: [{ id: MALHA_ID, jazida_id: JAZIDA_ID, raio_m: 30 }], error: null },
      });
      const result = await listMalhasByJazida(JAZIDA_ID);
      expect(result).toHaveLength(1);
    });
  });

  describe("createAmostra", () => {
    it("erra sem tenant resolvido", async () => {
      supabaseMock = buildSupabase({ app_user: { data: null, error: null } });
      const result = await createAmostra({
        ponto_coleta_camada_id: CAMADA_ID,
        massa_kg: 65,
        numero_lacre: "L-1",
        finalidade: "contraprova",
        data_coleta: null,
        observacao: null,
      });
      expect(result.error).toBeTruthy();
    });

    it("cria com sucesso e retorna id+codigo", async () => {
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        amostra: { data: { id: AMOSTRA_ID, codigo: "AM-000001" }, error: null },
      });
      const result = await createAmostra({
        ponto_coleta_camada_id: CAMADA_ID,
        massa_kg: 65,
        numero_lacre: "L-1",
        finalidade: "contraprova",
        data_coleta: null,
        observacao: null,
      });
      expect(result.id).toBe(AMOSTRA_ID);
      expect(result.codigo).toBe("AM-000001");
    });
  });

  describe("listAmostrasByJazida", () => {
    it("retorna array vazio quando a jazida não tem pontos", async () => {
      supabaseMock = buildSupabase({ ponto_coleta: { data: [], error: null } });
      await expect(listAmostrasByJazida(JAZIDA_ID)).resolves.toEqual([]);
    });

    it("retorna array vazio quando os pontos não têm camadas", async () => {
      supabaseMock = buildSupabase({
        ponto_coleta: { data: [{ id: "p1" }], error: null },
        ponto_coleta_camada: { data: [], error: null },
      });
      await expect(listAmostrasByJazida(JAZIDA_ID)).resolves.toEqual([]);
    });

    it("agrega amostras de todas as camadas de todos os pontos da jazida", async () => {
      supabaseMock = buildSupabase({
        ponto_coleta: { data: [{ id: "p1" }, { id: "p2" }], error: null },
        ponto_coleta_camada: { data: [{ id: CAMADA_ID }], error: null },
        amostra: { data: [{ id: AMOSTRA_ID, codigo: "AM-000001" }], error: null },
      });
      const result = await listAmostrasByJazida(JAZIDA_ID);
      expect(result).toHaveLength(1);
    });
  });

  describe("descartarAmostra", () => {
    it("retorna ok em sucesso", async () => {
      supabaseMock = buildSupabase({ amostra: { data: null, error: null } });
      const result = await descartarAmostra({
        amostra_id: AMOSTRA_ID,
        data_descarte: "2026-09-08",
        motivo_descarte: "Prazo de guarda expirado",
      });
      expect(result.ok).toBe(true);
    });

    it("propaga erro", async () => {
      supabaseMock = buildSupabase({
        amostra: { data: null, error: { message: "violates row-level security policy" } },
      });
      const result = await descartarAmostra({
        amostra_id: AMOSTRA_ID,
        data_descarte: "2026-09-08",
        motivo_descarte: "x",
      });
      expect(result.ok).toBe(false);
    });
  });
});
