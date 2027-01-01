import { describe, it, expect, vi, beforeEach } from "vitest";

const { rpc, podeApontar, agendarAvisosNc, subirFotosEm, apagarFoto, obraDaDescarga } = vi.hoisted(() => ({
  rpc: vi.fn(),
  podeApontar: vi.fn(),
  agendarAvisosNc: vi.fn(),
  subirFotosEm: vi.fn(),
  apagarFoto: vi.fn(),
  obraDaDescarga: vi.fn(),
}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc }) }));
vi.mock("@/lib/auth", () => ({ podeApontar }));
vi.mock("@/lib/carga/avisos", () => ({ agendarAvisosNc }));
vi.mock("@/lib/carga/queries", () => ({ subirFotosEm, apagarFoto, subirFoto: vi.fn(), urlFoto: vi.fn() }));
vi.mock("../queries", async (orig) => ({ ...(await orig<typeof import("../queries")>()), obraDaDescarga }));

import { anexarFotosDescargaOffline, sincronizarDescargaOffline } from "../sync";
import { DESCARGA_OFFLINE_SCHEMA } from "../schema";

const DADOS = DESCARGA_OFFLINE_SCHEMA.parse({
  descarga_id: "11111111-1111-4111-8111-111111111111",
  obra_id: "11111111-1111-4111-8111-111111111114",
  codigo: "K7M2-Q9T6", rodovia: "BR-116", km: "410,05", faixa: "faixa_a", temperatura_c: "152",
  termometro_id: "11111111-1111-4111-8111-111111111115",
  aplicacao_id: "11111111-1111-4111-8111-111111111116",
  aplicacao_nova: null,
  data_hora: "2026-12-01T12:00:00.000Z",
  gps: { lat: -12, lng: -38, precisaoM: 5 },
});
const LINHA = {
  descarga_id: DADOS.descarga_id, descarga_status: "registrada", descarga_codigo: "K7M2-Q9T6", descarga_nc: null,
  descarga_nc_numero: null, descarga_localizacao: "conforme", descarga_nc_localizacao: null, descarga_nc_localizacao_numero: null,
  descarga_nc_localizacao_nova: false, descarga_aplicacao: DADOS.aplicacao_id, descarga_conferencia: ["carga_retida"], descarga_replay: false,
};
const F = { file: new File([new Uint8Array([1])], "f.jpg", { type: "image/jpeg" }), mime: "image/jpeg" };

beforeEach(() => {
  for (const f of [rpc, podeApontar, agendarAvisosNc, subirFotosEm, apagarFoto, obraDaDescarga]) f.mockReset();
  podeApontar.mockResolvedValue(true);
});

describe("sincronizarDescargaOffline", () => {
  it("permissão pela obra com podeApontar (a mesma do botão); sem permissão = 403 permanente", async () => {
    podeApontar.mockResolvedValue(false);
    const r = await sincronizarDescargaOffline(DADOS);
    expect(podeApontar).toHaveBeenCalledWith(DADOS.obra_id);
    expect(r).toMatchObject({ status: 403, body: { ok: false, code: "forbidden" } });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("chama fn_sync_descarga com a hora do aparelho e devolve a pendência", async () => {
    rpc.mockResolvedValue({ data: [LINHA], error: null });
    const r = await sincronizarDescargaOffline(DADOS);
    expect(rpc.mock.calls[0][0]).toBe("fn_sync_descarga");
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_id: DADOS.descarga_id, p_data_hora: DADOS.data_hora, p_gps_lat: -12 });
    expect(rpc.mock.calls[0][1]).not.toHaveProperty("p_foto_termometro_key");
    expect(r).toMatchObject({ status: 200, body: { ok: true, inserted: true, conferencia: ["carga_retida"] } });
  });

  it("6b: repassa o horário da fila (p_enfileirada_em); sem ele vai nulo", async () => {
    rpc.mockResolvedValue({ data: [LINHA], error: null });
    await sincronizarDescargaOffline(DADOS, "2026-11-30T10:00:00.000Z");
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_enfileirada_em: "2026-11-30T10:00:00.000Z" });
    await sincronizarDescargaOffline(DADOS);
    expect(rpc.mock.calls[1][1]).toMatchObject({ p_enfileirada_em: null });
  });

  it("carga ainda não sincronizada (40001) = 503 'aguardando': só esta op espera, a fila segue (6c)", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "40001", message: "x" } });
    expect(await sincronizarDescargaOffline(DADOS)).toMatchObject({ status: 503, body: { ok: false, code: "aguardando" } });
  });

  it("falha genérica continua server_error (para o drain)", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "x" } });
    expect(await sincronizarDescargaOffline(DADOS)).toMatchObject({ status: 503, body: { ok: false, code: "server_error" } });
  });

  it("0263: obra parada (OB001) = 400 permanente que continua na fila", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "OB001", message: "x" } });
    expect(await sincronizarDescargaOffline(DADOS)).toMatchObject({ status: 400, body: { ok: false, code: "validation", error: expect.stringMatching(/continua na fila/) } });
  });

  it("dado inválido (23514/23503) = 400 permanente; sessão = 401", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "x" } });
    expect(await sincronizarDescargaOffline(DADOS)).toMatchObject({ status: 400 });
    rpc.mockResolvedValue({ data: null, error: { code: "28000", message: "x" } });
    expect(await sincronizarDescargaOffline(DADOS)).toMatchObject({ status: 401 });
  });

  it("T-272 F8: repassa o período escolhido (p_aplicacao_periodo) e PM001/PM003 são 400 permanente com frase própria", async () => {
    const PERIODO = "11111111-1111-4111-8111-111111111117";
    rpc.mockResolvedValue({ data: [LINHA], error: null });
    const nova = { trecho_id: "11111111-1111-4111-8111-111111111118", motivo: "manutencao_corretiva", espessura_mm: 50, periodo_medicao_id: PERIODO };
    await sincronizarDescargaOffline({ ...DADOS, aplicacao_nova: nova });
    expect(rpc.mock.calls[0][1]).toMatchObject({ p_aplicacao_periodo: PERIODO });
    await sincronizarDescargaOffline(DADOS);
    expect(rpc.mock.calls[1][1]).toMatchObject({ p_aplicacao_periodo: null });
    rpc.mockResolvedValue({ data: null, error: { code: "PM001", message: "x" } });
    expect(await sincronizarDescargaOffline(DADOS)).toMatchObject({ status: 400, body: { ok: false, code: "validation", error: expect.stringMatching(/período de medição/i) } });
    rpc.mockResolvedValue({ data: null, error: { code: "PM003", message: "x" } });
    expect(await sincronizarDescargaOffline(DADOS)).toMatchObject({ status: 400, body: { ok: false, code: "validation", error: expect.stringMatching(/mais de um período/i) } });
  });

  it("replay não agenda aviso de novo", async () => {
    rpc.mockResolvedValue({ data: [{ ...LINHA, descarga_status: "recusada_pista", descarga_nc: "nc", descarga_replay: true }], error: null });
    const r = await sincronizarDescargaOffline(DADOS);
    expect(r.body).toMatchObject({ ok: true, inserted: false });
    expect(agendarAvisosNc).not.toHaveBeenCalled();
  });

  it("sem payload = 400", async () => {
    expect(await sincronizarDescargaOffline(undefined)).toMatchObject({ status: 400 });
  });
});

describe("anexarFotosDescargaOffline", () => {
  it("sobe na pasta da descarga e anexa; replay (já anexadas) apaga as recém-subidas", async () => {
    obraDaDescarga.mockResolvedValue(DADOS.obra_id);
    subirFotosEm.mockResolvedValue({ keys: ["t/descarga/a/t.jpg", "t/descarga/a/d.jpg"] });
    rpc.mockResolvedValue({ data: false, error: null });
    const r = await anexarFotosDescargaOffline(DADOS.descarga_id, { termometro: F, descarga: F });
    expect(subirFotosEm.mock.calls[0][0]).toBe("descarga");
    expect(rpc.mock.calls[0][0]).toBe("anexar_fotos_descarga");
    expect(apagarFoto).toHaveBeenCalledWith("t/descarga/a/t.jpg", "t/descarga/a/d.jpg");
    expect(r).toMatchObject({ status: 200, body: { ok: true, inserted: false } });
  });

  it("descarga invisível ou sem permissão = 403", async () => {
    obraDaDescarga.mockResolvedValue(null);
    expect(await anexarFotosDescargaOffline(DADOS.descarga_id, { termometro: F, descarga: F })).toMatchObject({ status: 403 });
  });
});
