import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * T-250 6b (DECISÃO-91): detalhe da descarga. A linha é lida sob RLS ANTES de assinar as fotos; quem não vê a
 * descarga não recebe URL. Só a foto estampada (sem original), a do termômetro e a do retorno.
 */
const h = vi.hoisted(() => ({ linha: null as Record<string, unknown> | null, assinadas: [] as string[] }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: h.linha, error: null }) };
      return q;
    },
    storage: {
      from: () => ({
        createSignedUrl: async (key: string) => {
          h.assinadas.push(key);
          return { data: { signedUrl: `https://r2/${key}?sig` }, error: null };
        },
      }),
    },
  }),
}));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/neon/tentativas", () => ({ tentativaBloqueada: vi.fn(), ipDoCliente: async () => "1" }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: async () => "t" }));

import { getDescarga } from "../queries";

const LINHA = {
  id: "d-1", codigo: "K7M2-Q9T6", status: "recusada_pista", data_hora: "2026-12-01T15:00:00Z", rodovia: "BR-116", km: "410.050",
  faixa: "faixa_a", temperatura_c: "120.0", temperatura_min_c: "145.0", temperatura_max_c: "165.0", localizacao: "fora",
  localizacao_imprecisa: false, outra_obra: false, justificativa_obra: null, km_fora_trecho: false, justificativa_km: null,
  gps_lat: "-12.02", gps_lng: "-38", gps_precisao_m: "5.0", gps_distancia_m: "2162.7", aplicacao_id: null,
  conferencia_motivos: null, conferencia_status: null, conferencia_justificativa: null, fotos_pendentes: false,
  recusa_destino: "retorno_usina", recusa_observacao: "Voltou", recusa_encerrada_em: null, motivo_cancelamento: null,
  anonimizada_em: "2026-12-30T12:00:00Z", obra_id: "o-1", nc_id: "nc-1", nc_localizacao_id: "nc-2",
  foto_termometro_key: "t/descarga/a/termometro.jpg", foto_descarga_key: "t/descarga/a/descarga-estampa.jpg", recusa_foto_key: "t/descarga/b/retorno.jpg",
};

beforeEach(() => {
  h.linha = null;
  h.assinadas = [];
});

describe("getDescarga", () => {
  it("descarga invisível (RLS) = nulo, sem assinar nenhuma foto", async () => {
    expect(await getDescarga("d-1")).toBeNull();
    expect(h.assinadas).toEqual([]);
  });

  it("lê a linha e assina as 3 fotos; dados numéricos convertidos", async () => {
    h.linha = LINHA;
    const d = await getDescarga("d-1");
    expect(d).toMatchObject({
      id: "d-1", status: "recusada_pista", km: 410.05, temperaturaC: 120, faixaChegada: { min: 145, max: 165 },
      gps: { lat: -12.02, lng: -38, precisaoM: 5, distanciaM: 2162.7 }, anonimizadaEm: "2026-12-30T12:00:00Z", ncId: "nc-1", ncLocalizacaoId: "nc-2",
      fotos: {
        termometro: "https://r2/t/descarga/a/termometro.jpg?sig",
        descarga: "https://r2/t/descarga/a/descarga-estampa.jpg?sig",
        retorno: "https://r2/t/descarga/b/retorno.jpg?sig",
      },
    });
    expect(h.assinadas).toHaveLength(3);
  });

  it("sem carga ligada (6b): faixa nula", async () => {
    h.linha = { ...LINHA, temperatura_min_c: null, temperatura_max_c: null, foto_termometro_key: null, foto_descarga_key: null, recusa_foto_key: null };
    const d = await getDescarga("d-1");
    expect(d?.faixaChegada).toBeNull();
    expect(d?.fotos).toEqual({ termometro: null, descarga: null, retorno: null });
  });
});
