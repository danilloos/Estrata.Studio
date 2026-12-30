import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250 4a-b (DECISÃO-80): na saída só aparecem TERMÔMETROS com calibração vigente; o detalhe
 * da saída traz a foto da leitura e, na retida, a do destino — URL pré-assinada emitida DEPOIS
 * de ler a linha sob RLS (quem não vê a saída não recebe URL).
 */
const h = vi.hoisted(() => ({
  ops: [] as unknown[][],
  linha: null as unknown,
  assinadas: [] as string[],
  dados: {} as Record<string, unknown[]>,
  marca: vi.fn(),
}));

function builder(tabela: string) {
  const b: Record<string, unknown> = {};
  for (const op of ["select", "eq", "gte", "order", "is", "in", "limit"]) {
    b[op] = (...a: unknown[]) => (h.ops.push([tabela, op, ...a]), b);
  }
  b.maybeSingle = async () => ({ data: h.linha, error: null });
  b.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: h.dados[tabela] ?? [], error: null }).then(r);
  return b;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: (t: string) => builder(t),
    storage: {
      from: () => ({
        createSignedUrl: async (path: string) => {
          h.assinadas.push(path);
          return { data: { signedUrl: `https://r2/${path}?sig` }, error: null };
        },
      }),
    },
  }),
}));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/neon/tentativas", () => ({ tentativaBloqueada: vi.fn(), ipDoCliente: vi.fn() }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t1" }));
vi.mock("@/lib/obra/marca_queries", () => ({ carregarMarca: h.marca }));

import { getSaida, listObrasDestino, listTermometrosVigentes } from "../queries";

const LINHA = {
  id: "s1", codigo: "2345-678X", status: "retida", data_hora: "2026-12-01T12:00:00Z", placa: "ABC1D23", peso_t: 10,
  temperatura_c: 190, ticket_balanca: "TK", obra_id: "o1", rodovia: "BR-116", km: 410, sentido: "norte", faixa: "faixa_a",
  termometro_id: "t1", km_fora_trecho: false, peso_acima_capacidade: false, empreiteira_nao_habilitada: false,
  temperatura_min_c: 155, temperatura_max_c: 165, retencao_destino: "retorno_usina", retencao_encerrada_em: null,
  obra: { nome: "Obra" }, usina_id: "u1", usina: { nome: "U" }, cliente: { nome: "C" },
  lote: { codigo: "L", dosagem: { numero: "D" } }, saida_carga_motorista: null,
  foto_termometro_key: "t1/saida/a/termometro-1.jpg", retencao_foto_key: "t1/saida/b/destino-2.jpg",
};

beforeEach(() => {
  h.ops.length = 0;
  h.assinadas.length = 0;
  h.linha = null;
  h.dados = {};
});

describe("listObrasDestino — logo da estampa (DECISÃO-81)", () => {
  it("concessão da obra > cliente > nome da concessão em texto", async () => {
    // 4b-c (SEC-2): marca do cliente e das concessões por carregarMarca(), sem reler tenant/projeto aqui.
    h.dados = {
      usina_obra: [
        { obra: { id: "o1", nome: "Obra 1", projeto_id: "p1" } },
        { obra: { id: "o2", nome: "Obra 2", projeto_id: "p2" } },
        { obra: { id: "o3", nome: "Obra 3", projeto_id: "p-invisivel" } },
      ],
    };
    h.marca.mockResolvedValue({
      tenantNome: "Cliente", tenantLogoUrl: "/api/arquivos/publico/tenant-logos/c.png",
      concessoes: [
        { id: "p1", nome: "Rota", logoUrl: "/api/arquivos/publico/tenant-logos/p.png" },
        { id: "p2", nome: "Via Sul", logoUrl: null },
      ],
    });
    const obras = await listObrasDestino("u1");
    expect(h.marca).toHaveBeenCalled();
    expect(h.ops.some((o) => o[0] === "tenant" || o[0] === "projeto")).toBe(false);
    expect(obras[0]).toMatchObject({ concessao: "Rota", logo: { tipo: "imagem", url: "/api/arquivos/publico/tenant-logos/p.png" } });
    expect(obras[1]).toMatchObject({ concessao: "Via Sul", logo: { tipo: "imagem", url: "/api/arquivos/publico/tenant-logos/c.png" } });
    expect(obras[2]).toMatchObject({ concessao: "Cliente" });
    h.marca.mockResolvedValue({ tenantNome: "Cliente", tenantLogoUrl: null, concessoes: [{ id: "p2", nome: "Via Sul", logoUrl: null }] });
    expect((await listObrasDestino("u1"))[1].logo).toEqual({ tipo: "texto", texto: "Via Sul" });
  });
});

describe("listTermometrosVigentes", () => {
  it("só equipamento do tipo termometro", async () => {
    await listTermometrosVigentes();
    expect(h.ops).toContainEqual(["equipamento", "eq", "tipo", "termometro"]);
    expect(h.ops).toContainEqual(["equipamento", "is", "excluido_em", null]);
  });
});

describe("getSaida — fotos", () => {
  it("assina a foto da leitura e a do destino da retida", async () => {
    h.linha = LINHA;
    const d = await getSaida("s1");
    expect(d?.fotoTermometroUrl).toBe("https://r2/t1/saida/a/termometro-1.jpg?sig");
    expect(d?.fotoDestinoUrl).toBe("https://r2/t1/saida/b/destino-2.jpg?sig");
  });

  it("sem destino informado: só a foto da leitura", async () => {
    h.linha = { ...LINHA, retencao_foto_key: null };
    const d = await getSaida("s1");
    expect(d?.fotoDestinoUrl).toBeNull();
    expect(h.assinadas).toEqual(["t1/saida/a/termometro-1.jpg"]);
  });

  it("4b: assina a foto ESTAMPADA do caminhão (a original fica só para auditoria) e traz GPS e selo", async () => {
    h.linha = {
      ...LINHA, retencao_foto_key: null,
      foto_caminhao_key: "t1/saida/c/caminhao-estampa-3.jpg", foto_caminhao_original_key: "t1/saida/c/caminhao-original-3.jpg",
      localizacao: "fora", localizacao_imprecisa: true, gps_lat: "-12.961000", gps_lng: "-38.500000",
      gps_precisao_m: "150.0", gps_distancia_m: "995.7",
    };
    const d = await getSaida("s1");
    expect(d?.fotoCaminhaoUrl).toBe("https://r2/t1/saida/c/caminhao-estampa-3.jpg?sig");
    expect(h.assinadas).not.toContain("t1/saida/c/caminhao-original-3.jpg");
    expect(d?.gps).toEqual({ lat: -12.961, lng: -38.5, precisaoM: 150, distanciaM: 995.7 });
    expect(d?.saida).toMatchObject({ localizacao: "fora", localizacaoImprecisa: true });
    expect(d?.ticket).toMatchObject({ localizacao: "fora", localizacaoImprecisa: true });
  });

  it("4b: saída anterior (sem GPS gravado, sem foto do caminhão)", async () => {
    h.linha = LINHA;
    const d = await getSaida("s1");
    expect(d?.gps).toBeNull();
    expect(d?.anonimizadaEm).toBeNull();
    h.linha = { ...LINHA, anonimizada_em: "2026-12-30T12:00:00Z" };
    expect((await getSaida("s1"))?.anonimizadaEm).toBe("2026-12-30T12:00:00Z");
    expect(d?.fotoCaminhaoUrl).toBeNull();
    expect(d?.saida.localizacao).toBeNull();
  });

  it("saída que a RLS esconde: nenhuma URL é emitida", async () => {
    expect(await getSaida("s1")).toBeNull();
    expect(h.assinadas).toEqual([]);
  });
});
