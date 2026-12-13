import { describe, it, expect, vi, beforeEach } from "vitest";

type QueryResult = { data: unknown; error: unknown };
interface Chain extends QueryResult {
  eq: () => Chain;
  in: () => Chain;
  is: () => Chain;
  not: () => Chain;
  order: () => Chain;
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
    in: () => makeChain(result),
    is: () => makeChain(result),
    not: () => makeChain(result),
    order: () => makeChain(result),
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
  listJazidas,
  listJazidasForSelect,
  createJazida,
  listPontosByJazida,
  listPontoFotos,
  createPontoColeta,
  listEstudosByJazida,
  buildOrigemDestinoRow,
  buildOrigensDestinosExportRows,
  listPontosColetaParaMapa,
} from "../queries";

const USER_ID = "user-1";
const TENANT_ID = "tenant-1";

beforeEach(() => {
  requireUserMock.mockReset();
  requireUserMock.mockResolvedValue({ id: USER_ID });
});

describe("listJazidas", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({ jazida: { data: null, error: { message: "boom" } } });
    expect(await listJazidas()).toEqual([]);
  });

  it("lista jazidas ativas", async () => {
    supabaseMock = buildSupabase({
      jazida: {
        data: [
          {
            id: "j-1",
            codigo: "J-428B-S-116MG",
            nome_curto: "J428B",
            tipo: "jazida",
            municipio: "Alpercata",
            uf: "MG",
            km_ref: 428,
            latitude: -19.008,
            longitude: -41.987,
            volume_aproveitavel_m3: 20165.519,
            confianca_localizacao: "alta",
            ativo: true,
          },
        ],
        error: null,
      },
    });
    const rows = await listJazidas();
    expect(rows).toHaveLength(1);
    expect(rows[0].codigo).toBe("J-428B-S-116MG");
  });
});

describe("listJazidasForSelect", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({ jazida: { data: null, error: { message: "boom" } } });
    expect(await listJazidasForSelect()).toEqual([]);
  });
});

describe("createJazida", () => {
  const payload = {
    codigo: "J-428B-S-116MG",
    nome_curto: "J428B",
    variacoes: null,
    tipo: "jazida" as const,
    municipio: null,
    uf: "MG",
    rodovia: "BR-116",
    km_ref: 428,
    sentido: "S",
    latitude: null,
    longitude: null,
    geom: null,
    confianca_localizacao: "sem" as const,
    fonte_coordenada: null,
    proprietario_id: null,
    licenca_ambiental_numero: null,
    licenca_ambiental_validade: null,
    volume_aproveitavel_m3: null,
    distancia_referencia_km: null,
    uso_previsto: null,
    ativo: true,
  };

  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({ app_user: { data: null, error: null } });
    const result = await createJazida(payload, null);
    expect(result.error).toBeTruthy();
  });

  it("insere com sucesso, espalhando geo-auditoria", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      jazida: { data: { id: "jazida-1" }, error: null },
    });
    const result = await createJazida(payload, { lat: -19, lng: -41 });
    expect(result.id).toBe("jazida-1");
  });

  it("traduz erro de código duplicado", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      jazida: {
        data: null,
        error: { message: "duplicate key value violates unique constraint" },
      },
    });
    const result = await createJazida(payload, null);
    expect(result.error).toContain("Já existe uma jazida com este código");
  });

  it("traduz violação de RLS (não-admin)", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      jazida: {
        data: null,
        error: { message: "new row violates row-level security policy" },
      },
    });
    const result = await createJazida(payload, null);
    expect(result.error).toContain("admin do tenant");
  });
});

describe("listPontosByJazida", () => {
  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({ ponto_coleta: { data: null, error: { message: "boom" } } });
    expect(await listPontosByJazida("j-1")).toEqual([]);
  });

  it("junta camadas por ponto (fotos vazias sem storage)", async () => {
    supabaseMock = buildSupabase({
      ponto_coleta: {
        data: [
          {
            id: "p-1",
            jazida_id: "j-1",
            codigo: "AM 01",
            data_coleta: "2026-05-12",
            etapa: "etapa_2",
            campanha: "Nova Coleta 12-05-26",
            tipo_ponto: null,
            latitude: -19,
            longitude: -41,
            profundidade_m: 1.5,
            nivel_agua_m: null,
            observacao: null,
          },
        ],
        error: null,
      },
      ponto_coleta_camada: {
        data: [
          {
            id: "c-1",
            ponto_coleta_id: "p-1",
            ordem: 1,
            cota_inicial_m: 0,
            cota_final_m: 1.5,
            espessura_m: 1.5,
            horizonte_aproveitavel: true,
            descricao: "Cascalho",
          },
        ],
        error: null,
      },
      ponto_coleta_foto: { data: [], error: null },
    });
    const rows = await listPontosByJazida("j-1");
    expect(rows).toHaveLength(1);
    expect(rows[0].camadas).toHaveLength(1);
    expect(rows[0].camadas[0].horizonte_aproveitavel).toBe(true);
    expect(rows[0].fotos).toEqual([]);
  });
});

// --- listPontoFotos (T-113) ------------------------------------------------

describe("listPontoFotos", () => {
  it("retorna [] sem consultar nada quando pontoIds é vazio", async () => {
    const createSignedUrls = vi.fn();
    supabaseMock = {
      ...buildSupabase({}),
      storage: { from: () => ({ createSignedUrls }) },
    } as unknown as ReturnType<typeof buildSupabase>;
    expect(await listPontoFotos([])).toEqual([]);
    expect(createSignedUrls).not.toHaveBeenCalled();
  });

  it("faz 1 chamada createSignedUrls para todas as fotos — não 1 por foto (regressão do N+1)", async () => {
    const createSignedUrls = vi.fn().mockResolvedValue({
      data: [
        { path: "jazida/p-1/a.jpg", signedUrl: "https://x/a.jpg?t=1", error: null },
        { path: "jazida/p-1/b.jpg", signedUrl: "https://x/b.jpg?t=2", error: null },
        { path: "jazida/p-2/c.jpg", signedUrl: "https://x/c.jpg?t=3", error: null },
      ],
      error: null,
    });
    supabaseMock = {
      ...buildSupabase({
        ponto_coleta_foto: {
          data: [
            { id: "f-1", ponto_coleta_id: "p-1", storage_key: "jazida/p-1/a.jpg", nome_arquivo: "a.jpg" },
            { id: "f-2", ponto_coleta_id: "p-1", storage_key: "jazida/p-1/b.jpg", nome_arquivo: "b.jpg" },
            { id: "f-3", ponto_coleta_id: "p-2", storage_key: "jazida/p-2/c.jpg", nome_arquivo: "c.jpg" },
          ],
          error: null,
        },
      }),
      storage: { from: () => ({ createSignedUrls }) },
    } as unknown as ReturnType<typeof buildSupabase>;

    const rows = await listPontoFotos(["p-1", "p-2"]);

    expect(createSignedUrls).toHaveBeenCalledTimes(1);
    expect(createSignedUrls).toHaveBeenCalledWith(
      ["jazida/p-1/a.jpg", "jazida/p-1/b.jpg", "jazida/p-2/c.jpg"],
      3600
    );
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.id === "f-2")!.url).toBe("https://x/b.jpg?t=2");
  });

  it("mapeia a URL de volta por storage_key mesmo se a resposta vier fora de ordem", async () => {
    const createSignedUrls = vi.fn().mockResolvedValue({
      data: [
        { path: "jazida/p-1/b.jpg", signedUrl: "https://x/b.jpg", error: null },
        { path: "jazida/p-1/a.jpg", signedUrl: "https://x/a.jpg", error: null },
      ],
      error: null,
    });
    supabaseMock = {
      ...buildSupabase({
        ponto_coleta_foto: {
          data: [
            { id: "f-1", ponto_coleta_id: "p-1", storage_key: "jazida/p-1/a.jpg", nome_arquivo: "a.jpg" },
            { id: "f-2", ponto_coleta_id: "p-1", storage_key: "jazida/p-1/b.jpg", nome_arquivo: "b.jpg" },
          ],
          error: null,
        },
      }),
      storage: { from: () => ({ createSignedUrls }) },
    } as unknown as ReturnType<typeof buildSupabase>;

    const rows = await listPontoFotos(["p-1"]);
    expect(rows.find((r) => r.id === "f-1")!.url).toBe("https://x/a.jpg");
    expect(rows.find((r) => r.id === "f-2")!.url).toBe("https://x/b.jpg");
  });

  it("url vira string vazia (não lança) quando createSignedUrls falha", async () => {
    const createSignedUrls = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "bucket indisponível" },
    });
    supabaseMock = {
      ...buildSupabase({
        ponto_coleta_foto: {
          data: [
            { id: "f-1", ponto_coleta_id: "p-1", storage_key: "jazida/p-1/a.jpg", nome_arquivo: "a.jpg" },
          ],
          error: null,
        },
      }),
      storage: { from: () => ({ createSignedUrls }) },
    } as unknown as ReturnType<typeof buildSupabase>;

    const rows = await listPontoFotos(["p-1"]);
    expect(rows).toHaveLength(1);
    expect(rows[0].url).toBe("");
  });
});

describe("createPontoColeta", () => {
  const payload = {
    jazida_id: "j-1",
    codigo: "AM 01",
    data_coleta: "2026-05-12",
    etapa: "etapa_2",
    campanha: "Nova Coleta 12-05-26",
    tipo_ponto: null,
    latitude: -19,
    longitude: -41,
    geom: { type: "Point" as const, coordinates: [-41, -19] as [number, number] },
    profundidade_m: 1.5,
    nivel_agua_m: null,
    observacao: null,
  };

  it("retorna error quando tenant não resolvível", async () => {
    supabaseMock = buildSupabase({ app_user: { data: null, error: null } });
    const result = await createPontoColeta(payload, null);
    expect(result.error).toBeTruthy();
  });

  it("traduz código de ponto duplicado", async () => {
    supabaseMock = buildSupabase({
      app_user: { data: { tenant_id: TENANT_ID }, error: null },
      ponto_coleta: {
        data: null,
        error: { message: "duplicate key value violates unique constraint" },
      },
    });
    const result = await createPontoColeta(payload, null);
    expect(result.error).toContain("ponto com este código");
  });
});

describe("listEstudosByJazida", () => {
  it("retorna estudos vinculados via jazida_id", async () => {
    supabaseMock = buildSupabase({
      estudo_solo: {
        data: [
          {
            id: "es-1",
            numero: "ES-001",
            nome_fonte: "Jazida Km 42",
            isc_alvo: 20,
            ativo: true,
            criado_em: "2026-08-01T00:00:00Z",
          },
        ],
        error: null,
      },
    });
    const rows = await listEstudosByJazida("j-1");
    expect(rows).toHaveLength(1);
    expect(rows[0].numero).toBe("ES-001");
  });
});

describe("buildOrigemDestinoRow (export Estrata)", () => {
  it("projeta as 10 colunas canônicas com coords e observação", () => {
    const row = buildOrigemDestinoRow({
      id: "j-1",
      codigo: "J-428B-S-116MG",
      nome_curto: "J428B",
      tipo: "jazida",
      municipio: "Alpercata",
      uf: "MG",
      km_ref: 428,
      latitude: -19.008038,
      longitude: -41.987104,
      volume_aproveitavel_m3: 20165.519,
      confianca_localizacao: "alta",
      ativo: true,
      uso_previsto: "Reforço do subleito",
    } as Parameters<typeof buildOrigemDestinoRow>[0]);
    expect(row.ID).toBe("j-1");
    expect(row.Nome).toBe("J428B");
    expect(row.Tipo).toBe("JAZIDA");
    expect(row.Municipio).toBe("Alpercata");
    expect(row.UF).toBe("MG");
    expect(row["Km ref"]).toBe("428");
    expect(row.Latitude).toBe("-19.008038");
    expect(row.Longitude).toBe("-41.987104");
    expect(row["Google Maps URL"]).toContain("-19.008038,-41.987104");
    expect(row.Observacao).toContain("Reforço do subleito");
    expect(row.Observacao).toContain("Volume aproveitável");
  });

  it("sem coords: lat/lng/URL vazias e município default", () => {
    const row = buildOrigemDestinoRow({
      id: "j-2",
      codigo: "J-100-N-116MG",
      nome_curto: "J100",
      tipo: "emprestimo",
      municipio: null,
      uf: null,
      km_ref: null,
      latitude: null,
      longitude: null,
      volume_aproveitavel_m3: null,
      confianca_localizacao: "sem",
      ativo: true,
    } as Parameters<typeof buildOrigemDestinoRow>[0]);
    expect(row.Tipo).toBe("EMPRESTIMO");
    expect(row.Municipio).toBe("Não identificado");
    expect(row.Latitude).toBe("");
    expect(row["Google Maps URL"]).toBe("");
  });
});

describe("buildOrigensDestinosExportRows", () => {
  it("delega para listJazidas", async () => {
    supabaseMock = buildSupabase({
      jazida: {
        data: [
          {
            id: "j-1",
            codigo: "J-428B-S-116MG",
            nome_curto: "J428B",
            tipo: "jazida",
            municipio: null,
            uf: "MG",
            km_ref: null,
            latitude: null,
            longitude: null,
            volume_aproveitavel_m3: null,
            confianca_localizacao: "sem",
            ativo: true,
          },
        ],
        error: null,
      },
    });
    const rows = await buildOrigensDestinosExportRows();
    expect(rows).toHaveLength(1);
    expect(rows[0].Nome).toBe("J428B");
  });
});

describe("listPontosColetaParaMapa", () => {
  it("devolve só os pontos com coordenada, numéricos já convertidos", async () => {
    supabaseMock = buildSupabase({
      ponto_coleta: {
        data: [
          { id: "pc-1", codigo: "F-01", latitude: "-12.25", longitude: "-41.5", jazida_id: "j-1" },
          { id: "pc-2", codigo: "F-02", latitude: null, longitude: null, jazida_id: "j-1" },
        ],
        error: null,
      },
    });
    expect(await listPontosColetaParaMapa()).toEqual([
      { id: "pc-1", codigo: "F-01", latitude: -12.25, longitude: -41.5, jazida_id: "j-1" },
    ]);
  });

  it("retorna [] em erro", async () => {
    supabaseMock = buildSupabase({ ponto_coleta: { data: null, error: { message: "boom" } } });
    expect(await listPontosColetaParaMapa()).toEqual([]);
  });
});
