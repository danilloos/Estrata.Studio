import { describe, it, expect, vi, beforeEach } from "vitest";

type Result = { data: unknown; error: unknown };

const rpcChamadas: { nome: string; args: Record<string, unknown> }[] = [];
const uploads: string[] = [];
const removidos: string[][] = [];
let rpcResposta: Result = { data: null, error: null };
let uploadErro: unknown = null;
const { tenantDe } = vi.hoisted(() => ({ tenantDe: vi.fn() }));

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: async (nome: string, args: Record<string, unknown>) => {
      rpcChamadas.push({ nome, args });
      return rpcResposta;
    },
    storage: {
      from: () => ({
        upload: async (path: string) => {
          uploads.push(path);
          return { error: uploadErro };
        },
        remove: async (paths: string[]) => {
          removidos.push(paths);
          return { error: null };
        },
      }),
    },
  }),
}));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({ rpc: vi.fn() }) }));
vi.mock("@/lib/neon/tentativas", () => ({ tentativaBloqueada: vi.fn(), ipDoCliente: async () => "1.2.3.4" }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: tenantDe }));

import {
  cancelarDescarga,
  consultarCarga,
  fecharAplicacao,
  ligarDescargaCarga,
  reabrirAplicacao,
  registrarDescarga,
  resolverAplicacaoPendente,
  resolverConferenciaDescarga,
} from "../queries";

const VALORES = {
  descarga_id: "11111111-1111-4111-8111-111111111111",
  obra_id: "22222222-2222-4222-8222-222222222222",
  codigo: "K7M2-Q9T6",
  rodovia: "BR-116", km: 410.05, faixa: "faixa_a", temperatura_c: 152,
  termometro_id: "33333333-3333-4333-8333-333333333333",
  aplicacao_id: "44444444-4444-4444-8444-444444444444",
  aplicacao_nova: { trecho_id: "55555555-5555-4555-8555-555555555555", motivo: "manutencao_corretiva", espessura_mm: 50 },
  justificativa_obra: undefined,
  justificativa_km: "Remendo no acesso",
};
const FOTO = new File([new Uint8Array([0xff, 0xd8, 0xff, 1])], "t.jpg", { type: "image/jpeg" });
const F = { file: FOTO, mime: "image/jpeg" };
const GPS = { lat: -12.00045, lng: -38, precisaoM: 6, lidoEm: "2026-12-01T15:00:00.000Z" };

beforeEach(() => {
  rpcChamadas.length = 0;
  uploads.length = 0;
  removidos.length = 0;
  rpcResposta = { data: null, error: null };
  uploadErro = null;
  tenantDe.mockReset().mockResolvedValue("tenant-1");
});

describe("registrarDescarga", () => {
  it("sobe as 2 fotos na pasta da descarga e manda a chave do cliente, a aplicação nova e o GPS cru", async () => {
    rpcResposta = {
      data: [{
        descarga_id: VALORES.descarga_id, descarga_status: "registrada", descarga_codigo: "K7M2-Q9T6",
        descarga_nc: null, descarga_nc_numero: null, descarga_localizacao: "conforme", descarga_nc_localizacao: null,
        descarga_nc_localizacao_numero: null, descarga_nc_localizacao_nova: false, descarga_aplicacao: VALORES.aplicacao_id,
        descarga_conferencia: [], descarga_replay: false,
      }],
      error: null,
    };
    const r = await registrarDescarga(VALORES, { termometro: F, descarga: F }, GPS);
    expect(r).toMatchObject({ ok: true, id: VALORES.descarga_id, status: "registrada", localizacao: "conforme", aplicacaoId: VALORES.aplicacao_id });
    expect(uploads).toHaveLength(2);
    for (const u of uploads) expect(u).toMatch(/^tenant-1\/descarga\/[0-9a-f-]+\//);
    const { nome, args } = rpcChamadas[0];
    expect(nome).toBe("registrar_descarga");
    expect(args).toMatchObject({
      p_id: VALORES.descarga_id, p_obra: VALORES.obra_id, p_codigo: "K7M2-Q9T6", p_km: 410.05,
      p_foto_termometro_key: uploads[0], p_foto_descarga_key: uploads[1],
      p_gps_lat: -12.00045, p_gps_lng: -38, p_gps_precisao_m: 6, p_gps_lido_em: GPS.lidoEm,
      p_aplicacao: VALORES.aplicacao_id, p_aplicacao_trecho: VALORES.aplicacao_nova.trecho_id,
      p_aplicacao_motivo: "manutencao_corretiva", p_aplicacao_espessura: 50,
      p_justificativa_obra: null, p_justificativa_km: "Remendo no acesso",
    });
  });

  it("erro do banco pelo SQLSTATE: frase do módulo e apaga as fotos que subiram", async () => {
    rpcResposta = { data: null, error: { code: "23514", message: "Carga retida na usina: não vale para descarga." } };
    const r = await registrarDescarga(VALORES, { termometro: F, descarga: F }, null);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/retida|cancelada|já descarregada/i);
    expect(removidos.flat()).toEqual(uploads);
    expect(rpcChamadas[0].args).toMatchObject({ p_gps_lat: null, p_gps_lng: null, p_gps_precisao_m: null });
  });

  it("42501 vira frase de permissão", async () => {
    rpcResposta = { data: null, error: { code: "42501", message: "x" } };
    const r = await registrarDescarga(VALORES, { termometro: F, descarga: F }, null);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/permissão/i) });
  });

  it("falha no upload não chama o banco", async () => {
    uploadErro = { message: "rede" };
    const r = await registrarDescarga(VALORES, { termometro: F, descarga: F }, null);
    expect(r.ok).toBe(false);
    expect(rpcChamadas).toHaveLength(0);
  });
});

describe("consultarCarga", () => {
  it("conferência Luhn antes de consultar: código com troca de sinal nem chega ao banco", async () => {
    const r = await consultarCarga("K7M2-Q9T7", VALORES.obra_id);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/confira/i) });
    expect(rpcChamadas).toHaveLength(0);
  });

  it("mapeia a carga e a faixa da chegada", async () => {
    rpcResposta = {
      data: {
        saida_id: "s-1", codigo: "K7M2-Q9T6", status: "emitida", data_hora: "2026-12-01T14:00:00Z", placa: "ABC1D23",
        peso_t: "18.000", temperatura_saida_c: "160.0", lote: "SAI02-20261201-001", usina: "Usina", traco: "DOS-1",
        obra_id: VALORES.obra_id, obra: "Obra", rodovia: "BR-116", km: "410.000", sentido: "norte", faixa: "faixa_a",
        outra_obra: false, ja_descarregada: false, faixa_min_c: "145", faixa_max_c: "165.0",
      },
      error: null,
    };
    const r = await consultarCarga("k7m2 q9t6", VALORES.obra_id);
    expect(rpcChamadas[0]).toEqual({ nome: "carga_para_descarga", args: { p_codigo: "K7M2-Q9T6", p_obra: VALORES.obra_id } });
    expect(r).toMatchObject({ ok: true, carga: { saidaId: "s-1", pesoT: 18, km: 410, faixaChegada: { min: 145, max: 165 }, jaDescarregada: false } });
  });

  it("não achou → mensagem; sem permissão → frase de permissão", async () => {
    rpcResposta = { data: null, error: null };
    // 6c (DECISÃO-92): "não encontrada" é sinalizada — a tela registra como pendente (fila) em vez de recusar.
    expect(await consultarCarga("K7M2-Q9T6", VALORES.obra_id)).toEqual({ ok: false, naoEncontrada: true, error: expect.stringMatching(/ainda não chegou/i) });
    rpcResposta = { data: null, error: { code: "42501", message: "x" } };
    expect(await consultarCarga("K7M2-Q9T6", VALORES.obra_id)).toEqual({ ok: false, error: expect.stringMatching(/permissão/i) });
  });
});

describe("6b: fecharAplicacao / ligarDescargaCarga", () => {
  it("fechar chama a função do banco com a área; 23514 vira frase", async () => {
    rpcResposta = { data: null, error: { code: "23514", message: "x" } };
    const r = await fecharAplicacao("a-1", 120.5);
    expect(rpcChamadas[0]).toEqual({ nome: "fechar_aplicacao_descarga", args: { p_aplicacao: "a-1", p_area_m2: 120.5 } });
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/área|fechada|descarga/i) });
  });

  it("ligar confere o sinal antes e devolve o status resultante", async () => {
    expect(await ligarDescargaCarga("d-1", "K7M2-Q9T7")).toEqual({ ok: false, error: expect.stringMatching(/confira/i) });
    expect(rpcChamadas).toHaveLength(0);
    rpcResposta = { data: "recusada_pista", error: null };
    expect(await ligarDescargaCarga("d-1", "k7m2q9t6")).toEqual({ ok: true, status: "recusada_pista" });
    expect(rpcChamadas[0]).toEqual({ nome: "ligar_descarga_carga", args: { p_descarga: "d-1", p_codigo: "K7M2-Q9T6" } });
  });
});

describe("0204: reabrir aplicação e decidir cadastro manual pendente", () => {
  it("reabrir chama reabrir_aplicacao com a justificativa; 42501, 23514 e PM001 viram frases próprias", async () => {
    rpcResposta = { data: null, error: null };
    expect(await reabrirAplicacao("a-1", "Área errada")).toEqual({ ok: true });
    expect(rpcChamadas[0]).toEqual({ nome: "reabrir_aplicacao", args: { p_aplicacao: "a-1", p_justificativa: "Área errada" } });
    rpcResposta = { data: null, error: { code: "42501", message: "x" } };
    expect(await reabrirAplicacao("a-1", "x")).toEqual({ ok: false, error: expect.stringMatching(/gestor/i) });
    rpcResposta = { data: null, error: { code: "23514", message: "x" } };
    expect(await reabrirAplicacao("a-1", "x")).toEqual({ ok: false, error: expect.stringMatching(/justificativa|fechada/i) });
    rpcResposta = { data: null, error: { code: "23P01", message: "x" } };
    expect(await reabrirAplicacao("a-1", "x")).toEqual({ ok: false, error: expect.stringMatching(/aberta|faixa/i) });
    rpcResposta = { data: null, error: { code: "PM001", message: "x" } };
    expect(await reabrirAplicacao("a-1", "x")).toEqual({ ok: false, error: expect.stringMatching(/período de medição.*não está aberto/i) });
  });

  it("resolver pendente chama resolver_aplicacao_pendente com decisão e justificativa", async () => {
    rpcResposta = { data: null, error: null };
    expect(await resolverAplicacaoPendente("p-1", "descartar", "Duplicada")).toEqual({ ok: true });
    expect(rpcChamadas[0]).toEqual({
      nome: "resolver_aplicacao_pendente",
      args: { p_id: "p-1", p_decisao: "descartar", p_justificativa: "Duplicada" },
    });
    rpcResposta = { data: null, error: { code: "42501", message: "x" } };
    expect(await resolverAplicacaoPendente("p-1", "aceitar", "x")).toEqual({ ok: false, error: expect.stringMatching(/gestor/i) });
  });
});

describe("resolverConferenciaDescarga", () => {
  it("chama a função do banco e traduz 23514", async () => {
    rpcResposta = { data: null, error: { code: "23514", message: "x" } };
    const r = await resolverConferenciaDescarga("d-1", "aceitar", "ok");
    expect(rpcChamadas[0]).toEqual({ nome: "resolver_conferencia_descarga", args: { p_descarga: "d-1", p_decisao: "aceitar", p_justificativa: "ok" } });
    expect(r.ok).toBe(false);
  });
});

// T-272 F8 (0175): período de medição na descarga.
describe("T-272 F8: período de medição", () => {
  const PERIODO = "66666666-6666-4666-8666-666666666666";
  const LINHA_OK = {
    data: [{
      descarga_id: VALORES.descarga_id, descarga_status: "registrada", descarga_codigo: "K7M2-Q9T6", descarga_nc: null,
      descarga_nc_numero: null, descarga_localizacao: "conforme", descarga_nc_localizacao: null, descarga_nc_localizacao_numero: null,
      descarga_nc_localizacao_nova: false, descarga_aplicacao: VALORES.aplicacao_id, descarga_conferencia: [], descarga_replay: false,
    }],
    error: null,
  };

  it("manda p_aplicacao_periodo com o período escolhido da aplicação nova; sem escolha vai nulo", async () => {
    rpcResposta = LINHA_OK;
    await registrarDescarga(
      { ...VALORES, aplicacao_nova: { ...VALORES.aplicacao_nova, periodo_medicao_id: PERIODO } },
      { termometro: F, descarga: F },
      null
    );
    expect(rpcChamadas[0].args).toMatchObject({ p_aplicacao_periodo: PERIODO });
    await registrarDescarga(VALORES, { termometro: F, descarga: F }, null);
    expect(rpcChamadas[1].args).toMatchObject({ p_aplicacao_periodo: null });
    await registrarDescarga({ ...VALORES, aplicacao_nova: null }, { termometro: F, descarga: F }, null);
    expect(rpcChamadas[2].args).toMatchObject({ p_aplicacao_periodo: null });
  });

  it("fatia 3: p_aplicacao_faixas = faixas da aplicação nova unidas à faixa da descarga; aplicação existente vai nula", async () => {
    rpcResposta = LINHA_OK;
    const nova = VALORES.aplicacao_nova;
    await registrarDescarga({ ...VALORES, faixa: "faixa_1", aplicacao_nova: { ...nova, faixas: ["faixa_2"] } }, { termometro: F, descarga: F }, null);
    expect(rpcChamadas[0].args).toMatchObject({ p_aplicacao_faixas: ["faixa_1", "faixa_2"] });
    await registrarDescarga({ ...VALORES, faixa: "central", aplicacao_nova: { ...nova } }, { termometro: F, descarga: F }, null);
    expect(rpcChamadas[1].args).toMatchObject({ p_aplicacao_faixas: ["central"] });
    await registrarDescarga({ ...VALORES, aplicacao_nova: null }, { termometro: F, descarga: F }, null);
    expect(rpcChamadas[2].args).toMatchObject({ p_aplicacao_faixas: null });
  });

  it("registrar: PM001 e PM003 viram frase própria (por SQLSTATE) e apagam as fotos", async () => {
    rpcResposta = { data: null, error: { code: "PM001", message: "qualquer texto" } };
    const a = await registrarDescarga(VALORES, { termometro: F, descarga: F }, null);
    expect(a).toEqual({ ok: false, error: expect.stringMatching(/período de medição.*não está aberto.*reabrir/i) });
    rpcResposta = { data: null, error: { code: "PM003", message: "qualquer texto" } };
    const b = await registrarDescarga(VALORES, { termometro: F, descarga: F }, null);
    expect(b).toEqual({ ok: false, error: expect.stringMatching(/mais de um período.*escolha/i) });
    expect(removidos.flat()).toHaveLength(uploads.length);
  });

  it("fechar, cancelar e resolver: PM001 vira a frase do período fechado", async () => {
    rpcResposta = { data: null, error: { code: "PM001", message: "x" } };
    const frase = expect.stringMatching(/período de medição.*não está aberto.*reabrir/i);
    expect(await fecharAplicacao("a-1", 10)).toEqual({ ok: false, error: frase });
    expect(await cancelarDescarga("d-1", "erro")).toEqual({ ok: false, error: frase });
    expect(await resolverConferenciaDescarga("d-1", "aceitar", "ok")).toEqual({ ok: false, error: frase });
  });
});
