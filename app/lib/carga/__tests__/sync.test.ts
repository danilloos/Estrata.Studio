import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  podeRegistrarSaida: vi.fn(),
  usinaDe: vi.fn(),
  subirFotos: vi.fn(),
  apagar: vi.fn(),
  agendarAvisosNc: vi.fn(),
  agendarAvisoConferencia: vi.fn(),
}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: h.rpc }) }));
vi.mock("@/lib/auth", () => ({ podeRegistrarSaida: h.podeRegistrarSaida }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("../queries", () => ({ usinaDe: h.usinaDe, subirFotos: h.subirFotos, apagarFoto: h.apagar }));
vi.mock("../avisos", () => ({
  agendarAvisosNc: h.agendarAvisosNc,
  agendarAvisoConferencia: h.agendarAvisoConferencia,
  avisosDaSaida: (r: { status: string; ncId?: string | null }) => (r.status === "retida" && r.ncId ? [{ ncId: r.ncId, numero: null }] : []),
}));

import { anexarFotosSaidaOffline, sincronizarSaidaOffline } from "../sync";

const U = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
const DADOS = {
  saida_id: U(0), lote_id: U(1), caminhao_id: U(2), obra_id: U(3), termometro_id: U(4), rodovia: "BR-116", km: 410.5,
  sentido: "norte", faixa: "faixa_a", peso_t: 18, temperatura_c: 160, ticket_balanca: "TK-1", codigo: "FFNA-AA2C",
  data_hora: "2026-12-01T12:00:00.000Z", gps: { lat: -12.97, lng: -38.5, precisaoM: 8, lidoEm: "2026-12-01T11:59:30.000Z" },
  copia_desatualizada: true, justificativa_peso: undefined, justificativa_empreiteira: undefined,
  motorista_nome: "Novo", motorista_whatsapp: "71999998888",
};
const LINHA = {
  saida_id: U(0), saida_codigo: "FFNA-AA2C", saida_status: "emitida", saida_nc: null, saida_nc_numero: null,
  saida_localizacao: "conforme", saida_nc_localizacao: null, saida_nc_localizacao_numero: null,
  saida_nc_localizacao_nova: false, saida_conferencia: [], saida_replay: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  h.usinaDe.mockResolvedValue("usina-1");
  h.podeRegistrarSaida.mockResolvedValue(true);
  h.rpc.mockResolvedValue({ data: [LINHA], error: null });
});

describe("sincronizarSaidaOffline (/api/sync, kind saida_create)", () => {
  it("permissão pela usina do LOTE com a mesma função do botão; manda tudo do celular ao fn_sync_saida", async () => {
    const r = await sincronizarSaidaOffline(DADOS);
    expect(h.usinaDe).toHaveBeenCalledWith("lote_usinagem", U(1));
    expect(h.podeRegistrarSaida).toHaveBeenCalledWith("usina-1");
    expect(h.rpc).toHaveBeenCalledWith("fn_sync_saida", expect.objectContaining({
      p_id: U(0), p_lote: U(1), p_codigo: "FFNA-AA2C", p_data_hora: "2026-12-01T12:00:00.000Z",
      p_gps_lat: -12.97, p_gps_lido_em: "2026-12-01T11:59:30.000Z", p_copia_desatualizada: true,
      p_motorista_nome: "Novo", p_motorista_whatsapp: "71999998888",
    }));
    expect(r).toEqual({ status: 200, body: { ok: true, inserted: true, saidaId: U(0), codigo: "FFNA-AA2C", conferencia: [] } });
  });

  it("sem permissão: 403 permanente, sem chamar o banco", async () => {
    h.podeRegistrarSaida.mockResolvedValue(false);
    const r = await sincronizarSaidaOffline(DADOS);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ ok: false, code: "forbidden" });
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("payload ausente = 400 bad_request", async () => {
    expect((await sincronizarSaidaOffline(undefined)).status).toBe(400);
  });

  it("erro do banco por SQLSTATE: 42501 → 403; 23503/23514 → 400 validation; 40001 → 503 (tenta de novo); 28000 → 401", async () => {
    const casos: [string, number, string][] = [
      ["42501", 403, "forbidden"], ["23503", 400, "validation"], ["23514", 400, "validation"],
      ["40001", 503, "server_error"], ["28000", 401, "unauthorized"], ["OB001", 400, "validation"],
    ];
    for (const [code, status, codigo] of casos) {
      h.rpc.mockResolvedValueOnce({ data: null, error: { code, message: "texto qualquer" } });
      const r = await sincronizarSaidaOffline(DADOS);
      expect([r.status, (r.body as { code?: string }).code]).toEqual([status, codigo]);
    }
  });

  it("pendência de conferência avisa fiscal e gestor (after); replay não avisa de novo", async () => {
    h.rpc.mockResolvedValueOnce({ data: [{ ...LINHA, saida_conferencia: ["ticket_repetido"] }], error: null });
    const r = await sincronizarSaidaOffline(DADOS);
    expect(r.body).toMatchObject({ ok: true, conferencia: ["ticket_repetido"] });
    expect(h.agendarAvisoConferencia).toHaveBeenCalledWith(U(0));
    h.agendarAvisoConferencia.mockClear();
    h.rpc.mockResolvedValueOnce({ data: [{ ...LINHA, saida_conferencia: ["ticket_repetido"], saida_replay: true }], error: null });
    const replay = await sincronizarSaidaOffline(DADOS);
    expect(replay.body).toMatchObject({ ok: true, inserted: false });
    expect(h.agendarAvisoConferencia).not.toHaveBeenCalled();
  });

  it("carga retida avisa a NC como online (after)", async () => {
    h.rpc.mockResolvedValueOnce({ data: [{ ...LINHA, saida_status: "retida", saida_nc: "nc-1" }], error: null });
    await sincronizarSaidaOffline(DADOS);
    expect(h.agendarAvisosNc).toHaveBeenCalledWith([{ ncId: "nc-1", numero: null }]);
  });
});

describe("anexarFotosSaidaOffline (/api/sync/saida-fotos)", () => {
  const F = { file: new File([new Uint8Array([0xff, 0xd8, 0xff])], "t.jpg", { type: "image/jpeg" }), mime: "image/jpeg" };
  const FOTOS = { termometro: F, caminhao: F };

  it("permissão pela usina da SAÍDA; sobe as 2 (sem a original, T-260) e anexa", async () => {
    h.subirFotos.mockResolvedValue({ keys: ["t/saida/a/t.jpg", "t/saida/a/c.jpg"] });
    h.rpc.mockResolvedValue({ data: true, error: null });
    const r = await anexarFotosSaidaOffline(U(0), FOTOS);
    expect(h.usinaDe).toHaveBeenCalledWith("saida_carga", U(0));
    expect(h.rpc).toHaveBeenCalledWith("anexar_fotos_saida", {
      p_saida: U(0), p_foto_termometro_key: "t/saida/a/t.jpg", p_foto_termometro_mime: "image/jpeg",
      p_foto_caminhao_key: "t/saida/a/c.jpg", p_foto_caminhao_original_key: null, p_foto_caminhao_mime: "image/jpeg",
    });
    expect(r).toEqual({ status: 200, body: { ok: true, inserted: true } });
  });

  it("replay (fotos já anexadas): apaga as que acabou de subir e responde ok", async () => {
    h.subirFotos.mockResolvedValue({ keys: ["a", "b"] });
    h.rpc.mockResolvedValue({ data: false, error: null });
    const r = await anexarFotosSaidaOffline(U(0), FOTOS);
    expect(r).toEqual({ status: 200, body: { ok: true, inserted: false } });
    expect(h.apagar).toHaveBeenCalledWith("a", "b");
  });

  it("falha no upload = 503 (a fila tenta de novo); saída que o usuário não vê = 403", async () => {
    h.subirFotos.mockResolvedValue({ error: "rede" });
    expect((await anexarFotosSaidaOffline(U(0), FOTOS)).status).toBe(503);
    h.usinaDe.mockResolvedValue(null);
    expect((await anexarFotosSaidaOffline(U(0), FOTOS)).status).toBe(403);
  });
});
