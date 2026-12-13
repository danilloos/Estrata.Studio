import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  eq: () => Chain;
  is: () => Chain;
  in: () => Chain;
  order: () => Chain;
  limit: () => Chain;
  update: () => Chain;
  single: () => Promise<QueryResult>;
  maybeSingle: () => Promise<QueryResult>;
  select: (cols?: unknown) => Chain;
}

function makeChain(result: QueryResult): Chain {
  const chain: Chain = {
    data: result.data,
    error: result.error,
    eq: () => makeChain(result),
    is: () => makeChain(result),
    in: () => makeChain(result),
    order: () => makeChain(result),
    limit: () => makeChain(result),
    update: () => makeChain(result),
    select: () => makeChain(result),
    single: () => Promise.resolve(result),
    maybeSingle: () => Promise.resolve(result),
  };
  return chain;
}

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    from: (table: string) => {
      const result = fromResults[table] ?? { data: null, error: null };
      const chain = makeChain(result);
      const insertChain = { ...makeChain(result), select: () => makeChain(result) };
      return { ...chain, insert: () => insertChain, upsert: () => makeChain(result) };
    },
    rpc: (fn: string) => {
      const r = fromResults[`rpc:${fn}`] ?? { data: null, error: null };
      return Promise.resolve(r);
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
  listEtapasByJazida,
  listEvidenciaStatusByJazida,
  listEvidenciasByJazida,
  upsertEvidencia,
  listNcsByJazida,
  createNc,
  updateNc,
  getAnaliseAtiva,
  createAnalise,
  listJazidasDashboard,
  isTenantAdmin,
  createEtapa,
  updateEtapa,
  liberarEtapa,
} from "../queries";

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const USER_ID = "22222222-2222-2222-2222-222222222222";
const JAZIDA_ID = "33333333-3333-3333-3333-333333333333";
const ETAPA_ID = "44444444-4444-4444-4444-444444444444";

describe("T-122a jazida_ciclo/queries", () => {
  beforeEach(() => {
    requireUserMock.mockReset();
    requireUserMock.mockResolvedValue({ id: USER_ID });
  });

  describe("listEtapasByJazida", () => {
    it("retorna as etapas ativas mapeadas", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida_etapa: {
          data: [{ id: ETAPA_ID, jazida_id: JAZIDA_ID, etapa: "etapa_1" }],
          error: null,
        },
      });

      // Act
      const result = await listEtapasByJazida(JAZIDA_ID);

      // Assert
      expect(result).toHaveLength(1);
      expect(result[0].etapa).toBe("etapa_1");
    });

    it("retorna array vazio em erro, sem lançar", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida_etapa: { data: null, error: { message: "boom" } },
      });

      // Act / Assert
      await expect(listEtapasByJazida(JAZIDA_ID)).resolves.toEqual([]);
    });
  });

  describe("listEvidenciaStatusByJazida", () => {
    it("retorna item_key/status", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida_evidencia: { data: [{ item_key: "coordenadas", status: "ok" }], error: null },
      });

      // Act
      const result = await listEvidenciaStatusByJazida(JAZIDA_ID);

      // Assert
      expect(result).toEqual([{ item_key: "coordenadas", status: "ok" }]);
    });
  });

  describe("isTenantAdmin", () => {
    it("deny by default em erro do RPC", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        "rpc:is_tenant_admin": { data: null, error: { message: "boom" } },
      });

      // Act / Assert
      await expect(isTenantAdmin()).resolves.toBe(false);
    });

    it("retorna true quando o RPC confirma", async () => {
      // Arrange
      supabaseMock = buildSupabase({ "rpc:is_tenant_admin": { data: true, error: null } });

      // Act / Assert
      await expect(isTenantAdmin()).resolves.toBe(true);
    });
  });

  describe("createEtapa", () => {
    it("erra sem tenant resolvido", async () => {
      // Arrange
      supabaseMock = buildSupabase({ app_user: { data: null, error: null } });

      // Act
      const result = await createEtapa({
        jazida_id: JAZIDA_ID,
        etapa: "etapa_1",
        status: "em_andamento",
        data_inicio: null,
        data_conclusao: null,
        observacao: null,
      });

      // Assert
      expect(result.error).toBeTruthy();
    });

    it("cria com sucesso e retorna id", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        jazida_etapa: { data: { id: ETAPA_ID }, error: null },
      });

      // Act
      const result = await createEtapa({
        jazida_id: JAZIDA_ID,
        etapa: "etapa_1",
        status: "em_andamento",
        data_inicio: null,
        data_conclusao: null,
        observacao: null,
      });

      // Assert
      expect(result.id).toBe(ETAPA_ID);
    });

    it("traduz duplicate key em mensagem amigável", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        jazida_etapa: { data: null, error: { message: "duplicate key value" } },
      });

      // Act
      const result = await createEtapa({
        jazida_id: JAZIDA_ID,
        etapa: "etapa_1",
        status: "em_andamento",
        data_inicio: null,
        data_conclusao: null,
        observacao: null,
      });

      // Assert
      expect(result.error).toMatch(/já existe/i);
    });
  });

  describe("updateEtapa", () => {
    it("propaga erro traduzido", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida_etapa: { data: null, error: { message: "violates row-level security policy" } },
      });

      // Act
      const result = await updateEtapa(ETAPA_ID, {
        status: "concluida",
        data_inicio: null,
        data_conclusao: "2026-09-07",
        observacao: null,
      });

      // Assert
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/admin/i);
    });

    it("retorna ok em sucesso", async () => {
      // Arrange
      supabaseMock = buildSupabase({ jazida_etapa: { data: null, error: null } });

      // Act / Assert
      await expect(
        updateEtapa(ETAPA_ID, {
          status: "em_andamento",
          data_inicio: null,
          data_conclusao: null,
          observacao: null,
        })
      ).resolves.toEqual({ ok: true });
    });
  });

  describe("liberarEtapa", () => {
    it("nega quando RLS não casa nenhuma linha (0 rows)", async () => {
      // Arrange — update de não-admin: a policy filtra e devolve array vazio,
      // não erro — é assim que a RLS da mig 0063 se comporta.
      supabaseMock = buildSupabase({ jazida_etapa: { data: [], error: null } });

      // Act
      const result = await liberarEtapa(ETAPA_ID);

      // Assert
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/admin/i);
    });

    it("confirma sucesso quando a linha é retornada", async () => {
      // Arrange
      supabaseMock = buildSupabase({ jazida_etapa: { data: [{ id: ETAPA_ID }], error: null } });

      // Act / Assert
      await expect(liberarEtapa(ETAPA_ID)).resolves.toEqual({ ok: true });
    });
  });

  describe("T-122b listEvidenciasByJazida", () => {
    it("retorna as linhas completas", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida_evidencia: {
          data: [{ item_key: "coordenadas", status: "ok", rastreabilidade: null }],
          error: null,
        },
      });

      // Act
      const result = await listEvidenciasByJazida(JAZIDA_ID);

      // Assert
      expect(result).toHaveLength(1);
      expect(result[0].item_key).toBe("coordenadas");
    });

    it("retorna array vazio em erro", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida_evidencia: { data: null, error: { message: "boom" } },
      });

      // Act / Assert
      await expect(listEvidenciasByJazida(JAZIDA_ID)).resolves.toEqual([]);
    });
  });

  describe("T-122b upsertEvidencia", () => {
    it("erra sem tenant resolvido", async () => {
      // Arrange
      supabaseMock = buildSupabase({ app_user: { data: null, error: null } });

      // Act
      const result = await upsertEvidencia({
        jazida_id: JAZIDA_ID,
        item_key: "coordenadas",
        status: "ok",
        rastreabilidade: null,
        observacao: null,
      });

      // Assert
      expect(result.ok).toBe(false);
    });

    it("upsert com sucesso", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        jazida_evidencia: { data: null, error: null },
      });

      // Act / Assert
      await expect(
        upsertEvidencia({
          jazida_id: JAZIDA_ID,
          item_key: "coordenadas",
          status: "ok",
          rastreabilidade: "Anexo 3 > p.4",
          observacao: null,
        })
      ).resolves.toEqual({ ok: true });
    });

    it("propaga erro do banco traduzido", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        jazida_evidencia: { data: null, error: { message: "algo inesperado" } },
      });

      // Act
      const result = await upsertEvidencia({
        jazida_id: JAZIDA_ID,
        item_key: "coordenadas",
        status: "ok",
        rastreabilidade: null,
        observacao: null,
      });

      // Assert
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
    });
  });

  describe("T-122b listNcsByJazida", () => {
    it("retorna as NCs da jazida", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida_nc: { data: [{ id: "nc-1", severidade: "maior", status: "aberta" }], error: null },
      });

      // Act
      const result = await listNcsByJazida(JAZIDA_ID);

      // Assert
      expect(result).toHaveLength(1);
    });
  });

  describe("T-122b createNc", () => {
    it("erra sem tenant resolvido", async () => {
      // Arrange
      supabaseMock = buildSupabase({ app_user: { data: null, error: null } });

      // Act
      const result = await createNc({
        jazida_id: JAZIDA_ID,
        severidade: "maior",
        item_key: null,
        descricao: "Divergência de coordenadas entre Anexo 3 e KMZ",
        status: "aberta",
        justificativa: null,
        rastreabilidade: null,
      });

      // Assert
      expect(result.error).toBeTruthy();
    });

    it("cria com sucesso e retorna id", async () => {
      // Arrange
      const NC_ID = "55555555-5555-5555-5555-555555555555";
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        jazida_nc: { data: { id: NC_ID }, error: null },
      });

      // Act
      const result = await createNc({
        jazida_id: JAZIDA_ID,
        severidade: "maior",
        item_key: null,
        descricao: "Divergência de coordenadas entre Anexo 3 e KMZ",
        status: "aberta",
        justificativa: null,
        rastreabilidade: null,
      });

      // Assert
      expect(result.id).toBe(NC_ID);
    });
  });

  describe("T-122b updateNc", () => {
    it("retorna ok em sucesso", async () => {
      // Arrange
      supabaseMock = buildSupabase({ jazida_nc: { data: null, error: null } });

      // Act / Assert
      await expect(
        updateNc("nc-1", JAZIDA_ID, {
          severidade: "maior",
          item_key: null,
          descricao: "desc",
          status: "resolvida",
          justificativa: null,
          rastreabilidade: null,
        })
      ).resolves.toEqual({ ok: true });
    });

    it("propaga erro traduzido", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida_nc: { data: null, error: { message: "violates row-level security policy" } },
      });

      // Act
      const result = await updateNc("nc-1", JAZIDA_ID, {
        severidade: "maior",
        item_key: null,
        descricao: "desc",
        status: "resolvida",
        justificativa: null,
        rastreabilidade: null,
      });

      // Assert
      expect(result.ok).toBe(false);
    });
  });

  describe("T-123 getAnaliseAtiva", () => {
    it("retorna null quando não há análise", async () => {
      // Arrange
      supabaseMock = buildSupabase({ jazida_analise: { data: null, error: null } });

      // Act / Assert
      await expect(getAnaliseAtiva(JAZIDA_ID)).resolves.toBeNull();
    });

    it("retorna a linha ativa quando existe", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida_analise: { data: { id: "an-1", nota: 3.5 }, error: null },
      });

      // Act
      const result = await getAnaliseAtiva(JAZIDA_ID);

      // Assert
      expect(result?.id).toBe("an-1");
    });
  });

  describe("T-123 createAnalise", () => {
    const payload = {
      jazida_id: JAZIDA_ID,
      nota: 3.5,
      nota_detalhe: null,
      conclusao_viabilidade: "viavel_com_restricoes" as const,
      status_tecnico: "apta_com_condicionantes" as const,
      confianca: "media" as const,
      uso_indicado: "sub_base" as const,
      acao_recomendada: "complementar_ensaios" as const,
      ins_ref: null,
      sugestao_automatica: null,
      parecer: "Parecer de teste.",
    };

    it("erra sem tenant resolvido", async () => {
      // Arrange
      supabaseMock = buildSupabase({ app_user: { data: null, error: null } });

      // Act
      const result = await createAnalise(payload);

      // Assert
      expect(result.error).toBeTruthy();
    });

    it("cria com sucesso e retorna id", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        jazida_analise: { data: { id: "an-2" }, error: null },
      });

      // Act
      const result = await createAnalise(payload);

      // Assert
      expect(result.id).toBe("an-2");
    });

    it("propaga erro de escrita", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        app_user: { data: { tenant_id: TENANT_ID }, error: null },
        jazida_analise: { data: null, error: { message: "violates row-level security policy" } },
      });

      // Act
      const result = await createAnalise(payload);

      // Assert
      expect(result.error).toBeTruthy();
    });
  });

  describe("T-124 listJazidasDashboard", () => {
    it("junta jazida + análise ativa + etapa mais avançada", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida: {
          data: [
            { id: JAZIDA_ID, codigo: "J-1", nome_curto: "Jazida 1", municipio: "Betim", uf: "MG", rodovia: "BR-381", latitude: -19.9, longitude: -44.1 },
          ],
          error: null,
        },
        jazida_analise: {
          data: [
            { jazida_id: JAZIDA_ID, nota: 4.2, conclusao_viabilidade: "viavel", status_tecnico: "apta_para_pavimento", acao_recomendada: "liberar_estudo_pavimento" },
          ],
          error: null,
        },
        jazida_etapa: {
          data: [
            { jazida_id: JAZIDA_ID, etapa: "etapa_2" },
          ],
          error: null,
        },
      });

      // Act
      const result = await listJazidasDashboard();

      // Assert
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        id: JAZIDA_ID,
        etapa_atual: "etapa_2",
        nota: 4.2,
        conclusao_viabilidade: "viavel",
      });
    });

    it("jazida sem análise/etapa vem com campos null, sem lançar", async () => {
      // Arrange
      supabaseMock = buildSupabase({
        jazida: { data: [{ id: JAZIDA_ID, codigo: "J-2", nome_curto: "Jazida 2" }], error: null },
        jazida_analise: { data: [], error: null },
        jazida_etapa: { data: [], error: null },
      });

      // Act
      const result = await listJazidasDashboard();

      // Assert
      expect(result[0].etapa_atual).toBeNull();
      expect(result[0].conclusao_viabilidade).toBeNull();
    });

    it("retorna array vazio em erro na query de jazida", async () => {
      // Arrange
      supabaseMock = buildSupabase({ jazida: { data: null, error: { message: "boom" } } });

      // Act / Assert
      await expect(listJazidasDashboard()).resolves.toEqual([]);
    });
  });
});
