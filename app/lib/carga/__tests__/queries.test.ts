import { describe, it, expect, vi, beforeEach } from "vitest";

type Result = { data: unknown; error: unknown };

const rpcChamadas: { nome: string; args: Record<string, unknown> }[] = [];
const uploads: string[] = [];
const removidos: string[][] = [];
let rpcResposta: Result = { data: null, error: null };
let uploadErro: unknown = null;
const { adminRpc, tentativa, tenantDe } = vi.hoisted(() => ({ adminRpc: vi.fn(), tentativa: vi.fn(), tenantDe: vi.fn() }));
const opcoesUpload: Record<string, unknown>[] = [];
let uploadsEmVoo = 0;
let maxEmVoo = 0;

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: async (nome: string, args: Record<string, unknown>) => {
      rpcChamadas.push({ nome, args });
      return rpcResposta;
    },
    storage: {
      from: () => ({
        upload: async (path: string, _f: unknown, opts: Record<string, unknown>) => {
          uploads.push(path);
          opcoesUpload.push(opts);
          uploadsEmVoo += 1;
          maxEmVoo = Math.max(maxEmVoo, uploadsEmVoo);
          await new Promise((r) => setTimeout(r, 5));
          uploadsEmVoo -= 1;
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
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({ rpc: adminRpc }) }));
vi.mock("@/lib/neon/tentativas", () => ({ tentativaBloqueada: tentativa, ipDoCliente: async () => "1.2.3.4" }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "user-1" }) }));
vi.mock("@/lib/tenant", () => ({ resolveTenantId: tenantDe }));

import { cancelarSaida, getTicketPublico, registrarSaida } from "../queries";

const VALORES = {
  lote_id: "l-1", caminhao_id: "c-1", obra_id: "o-1", termometro_id: "t-1",
  rodovia: "BR-116", km: 410.5, sentido: "norte", faixa: "faixa_a",
  peso_t: 18, temperatura_c: 160, ticket_balanca: "TK-1",
  justificativa_peso: undefined, justificativa_empreiteira: undefined,
};
const FOTO = new File([new Uint8Array([0xff, 0xd8, 0xff, 1])], "t.jpg", { type: "image/jpeg" });
const F = { file: FOTO, mime: "image/jpeg" };
const FOTOS = { termometro: F, caminhao: F };
const GPS = { lat: -12.97, lng: -38.5, precisaoM: 8 };

beforeEach(() => {
  rpcChamadas.length = 0;
  uploads.length = 0;
  removidos.length = 0;
  rpcResposta = { data: null, error: null };
  uploadErro = null;
  opcoesUpload.length = 0;
  uploadsEmVoo = 0;
  maxEmVoo = 0;
  tenantDe.mockReset().mockResolvedValue("tenant-1");
  adminRpc.mockReset();
  tentativa.mockReset().mockResolvedValue(false);
});

describe("registrarSaida", () => {
  it("sobe a foto na pasta do cliente, manda 5 códigos válidos e devolve id/código/status", async () => {
    rpcResposta = {
      data: [{ saida_id: "s-1", saida_codigo: "2345-678X", saida_status: "retida", saida_nc: "nc-1", saida_nc_numero: "NC-2026-0001" }],
      error: null,
    };
    const r = await registrarSaida(VALORES, FOTOS, GPS);
    expect(r).toEqual({
      ok: true, id: "s-1", codigo: "2345-678X", status: "retida", ncId: "nc-1", ncNumero: "NC-2026-0001",
      localizacao: null, ncLocalizacao: null,
    });
    expect(uploads[0]).toMatch(/^tenant-1\/saida\/[0-9a-f-]+\/termometro-\d+\.jpg$/);
    const { nome, args } = rpcChamadas[0];
    expect(nome).toBe("registrar_saida");
    expect(args.p_foto_termometro_key).toBe(uploads[0]);
    expect(args.p_codigos).toHaveLength(5);
    for (const c of args.p_codigos as string[]) expect(c).toMatch(/^[2-9A-HJKMNP-TV-Z]{4}-[2-9A-HJKMNP-TV-Z]{4}$/);
    expect(args).toMatchObject({ p_lote: "l-1", p_caminhao: "c-1", p_obra: "o-1", p_km: 410.5, p_justificativa_peso: null });
  });

  it("4b + T-260 (D14): sobe só a foto do caminhão estampada (sem a original) e manda o GPS cru (distância é do banco)", async () => {
    rpcResposta = {
      data: [{
        saida_id: "s-1", saida_codigo: "2345-678X", saida_status: "emitida", saida_nc: null, saida_nc_numero: null,
        saida_localizacao: "fora", saida_nc_localizacao: "nc-9", saida_nc_localizacao_numero: "NC-2026-0009", saida_nc_localizacao_nova: true,
      }],
      error: null,
    };
    const r = await registrarSaida(VALORES, FOTOS, GPS);
    expect(uploads).toHaveLength(2);
    expect(uploads[1]).toMatch(/^tenant-1\/saida\/[0-9a-f-]+\/caminhao-estampa-\d+\.jpg$/);
    expect(uploads.some((k) => k.includes("original"))).toBe(false);
    const { args } = rpcChamadas[0];
    expect(args).toMatchObject({
      p_foto_caminhao_key: uploads[1], p_foto_caminhao_mime: "image/jpeg",
      p_gps_lat: -12.97, p_gps_lng: -38.5, p_gps_precisao_m: 8,
    });
    expect(args).not.toHaveProperty("p_foto_caminhao_original_key");
    expect(args).not.toHaveProperty("p_gps_distancia_m");
    expect(r).toMatchObject({ ok: true, localizacao: "fora", ncLocalizacao: { id: "nc-9", numero: "NC-2026-0009", nova: true } });
  });

  it("4b: sem GPS manda nulos (o banco marca 'sem localização')", async () => {
    rpcResposta = { data: [{ saida_id: "s-1", saida_codigo: "2345-678X", saida_status: "emitida", saida_localizacao: "sem_gps" }], error: null };
    await registrarSaida(VALORES, FOTOS, null);
    expect(rpcChamadas[0].args).toMatchObject({ p_gps_lat: null, p_gps_lng: null, p_gps_precisao_m: null });
  });

  it("erro do banco: apaga AS DUAS fotos e escolhe a frase pelo SQLSTATE", async () => {
    rpcResposta = { data: null, error: { code: "23505", message: "texto do banco" } };
    const r = await registrarSaida(VALORES, FOTOS, GPS);
    expect(r).toEqual({ ok: false, error: expect.stringMatching(/ticket/i) });
    expect(removidos[0]).toEqual(uploads.slice(0, 2));
    rpcResposta = { data: null, error: { code: "23503", message: "x" } };
    expect((await registrarSaida(VALORES, FOTOS, GPS)).ok).toBe(false);
  });

  it("colisão do código da carga (40001) pede para tentar de novo; não fala de ticket", async () => {
    rpcResposta = { data: null, error: { code: "40001", message: "Código da carga já usado" } };
    const r = await registrarSaida(VALORES, FOTOS, GPS);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toMatch(/tente de novo/i);
      expect(r.error).not.toMatch(/ticket/i);
    }
  });

  it("DECISÃO-84: as 2 fotos sobem em paralelo, com o cliente resolvido uma vez e sem HEAD (upsert: chave com UUID)", async () => {
    rpcResposta = { data: [{ saida_id: "s-1", saida_codigo: "2345-678X", saida_status: "emitida" }], error: null };
    await registrarSaida(VALORES, FOTOS, GPS);
    expect(uploads).toHaveLength(2);
    expect(maxEmVoo).toBe(2);
    expect(tenantDe).toHaveBeenCalledTimes(1);
    for (const o of opcoesUpload) expect(o).toMatchObject({ upsert: true, contentType: "image/jpeg" });
  });

  it("DECISÃO-84: uma foto falha no meio do envio paralelo → apaga as que subiram e não chama o banco", async () => {
    let n = 0;
    uploadErro = null;
    const original = uploads.push.bind(uploads);
    uploads.push = (...p: string[]) => {
      n += 1;
      if (n === 2) uploadErro = { message: "rede" };
      return original(...p);
    };
    const r = await registrarSaida(VALORES, FOTOS, GPS);
    uploads.push = original;
    expect(r.ok).toBe(false);
    expect(rpcChamadas).toHaveLength(0);
  });

  it("5b: chave idempotente do cliente (p_id) e o código do celular como 1º candidato; troca de motorista vai junto", async () => {
    rpcResposta = { data: [{ saida_id: "s-1", saida_codigo: "FFNA-AA2C", saida_status: "emitida" }], error: null };
    await registrarSaida(
      { ...VALORES, saida_id: "11111111-1111-4111-8111-111111111110", codigo: "FFNA-AA2C", motorista_nome: "Novo", motorista_whatsapp: "71988887777" },
      FOTOS, GPS
    );
    const { args } = rpcChamadas[0];
    expect(args).toMatchObject({ p_id: "11111111-1111-4111-8111-111111111110", p_motorista_nome: "Novo", p_motorista_whatsapp: "71988887777" });
    expect((args.p_codigos as string[])[0]).toBe("FFNA-AA2C");
    expect(args.p_codigos).toHaveLength(5);
    rpcChamadas.length = 0;
    await registrarSaida(VALORES, FOTOS, GPS);
    expect(rpcChamadas[0].args).toMatchObject({ p_id: null, p_motorista_nome: null });
  });

  it("DECISÃO-84: manda o horário da leitura do GPS (p_gps_lido_em)", async () => {
    rpcResposta = { data: [{ saida_id: "s-1", saida_codigo: "2345-678X", saida_status: "emitida" }], error: null };
    await registrarSaida(VALORES, FOTOS, { ...GPS, lidoEm: "2026-12-01T12:00:00.000Z" });
    expect(rpcChamadas[0].args).toMatchObject({ p_gps_lido_em: "2026-12-01T12:00:00.000Z" });
    rpcChamadas.length = 0;
    await registrarSaida(VALORES, FOTOS, null);
    expect(rpcChamadas[0].args).toMatchObject({ p_gps_lido_em: null });
  });

  it("falha no upload não chama o banco", async () => {
    uploadErro = { message: "rede" };
    const r = await registrarSaida(VALORES, FOTOS, GPS);
    expect(r.ok).toBe(false);
    expect(rpcChamadas).toHaveLength(0);
  });
});

describe("cancelarSaida", () => {
  it("chama a função; retida/descarga (23514) e sem permissão (42501) viram frase", async () => {
    expect(await cancelarSaida("s-1", "erro")).toEqual({ ok: true });
    expect(rpcChamadas[0]).toEqual({ nome: "cancelar_saida", args: { p_saida: "s-1", p_motivo: "erro" } });
    rpcResposta = { data: null, error: { code: "23514", message: "x" } };
    expect((await cancelarSaida("s-1", "erro")).error).toMatch(/retida|descarga|cancelada/i);
    expect((await cancelarSaida("s-1", "erro")).error).toMatch(/lote.*fechado.*reabra/i);
    rpcResposta = { data: null, error: { code: "42501", message: "x" } };
    expect((await cancelarSaida("s-1", "erro")).error).toMatch(/permiss/i);
  });
});

describe("getTicketPublico", () => {
  it("código com conferência errada: avisa ANTES de consultar e sem contar tentativa", async () => {
    expect(await getTicketPublico("2345-678Y")).toEqual({ ok: false, motivo: "conferencia" });
    expect(adminRpc).not.toHaveBeenCalled();
    expect(tentativa).not.toHaveBeenCalled();
  });

  it("limite de tentativas estourado não consulta", async () => {
    tentativa.mockResolvedValue(true);
    expect(await getTicketPublico("2345-678X")).toEqual({ ok: false, motivo: "limite" });
    expect(adminRpc).not.toHaveBeenCalled();
  });

  it("consulta pela função pública e monta o ticket", async () => {
    adminRpc.mockResolvedValue({
      data: {
        codigo: "2345-678X", status: "retida", data_hora: "2026-12-01T12:00:00Z", placa: "ABC1D23", peso_t: "18.000",
        temperatura_c: "190.0", ticket_balanca: "TK-1", lote: "SAI01-20261201-001", usina: "Usina", traco: "DOS-1",
        cliente: "Cliente", obra: "Obra", rodovia: "BR-116", km: "410.500", sentido: "norte", faixa: "faixa_a",
        retencao_destino: null, retencao_encerrada: false, localizacao: "sem_gps", localizacao_imprecisa: false,
      },
      error: null,
    });
    const r = await getTicketPublico("2345678x");
    expect(adminRpc).toHaveBeenCalledWith("ticket_carga_publico", { p_codigo: "2345-678X" });
    expect(r).toMatchObject({
      ok: true,
      ticket: { codigo: "2345-678X", status: "retida", pesoT: 18, km: 410.5, localizacao: "sem_gps", localizacaoImprecisa: false },
    });
  });

  it("DECISÃO-82: o ticket público nunca leva chave/URL de foto nem coordenada (mesmo se vierem no JSON)", async () => {
    adminRpc.mockResolvedValue({
      data: {
        codigo: "2345-678X", status: "emitida", data_hora: "2026-12-01T12:00:00Z", placa: "ABC1D23", peso_t: 18,
        temperatura_c: 160, ticket_balanca: "TK-1", lote: "L", usina: "U", traco: "D", cliente: "C", obra: "O",
        rodovia: "BR-116", km: 410, sentido: "norte", faixa: "faixa_a", retencao_destino: null, retencao_encerrada: false,
        localizacao: "fora", localizacao_imprecisa: false,
        foto_caminhao_key: "t/saida/x/caminhao-estampa.jpg", foto_caminhao_original_key: "t/saida/x/o.jpg", gps_lat: -12.9,
      },
      error: null,
    });
    const r = await getTicketPublico("2345-678X");
    expect(r.ok).toBe(true);
    const texto = JSON.stringify(r);
    // Fatia 5: só o booleano `fotosPendentes` pode citar foto (sem chave nem URL).
    expect(texto.replace(/"fotosPendentes":(true|false)/, "")).not.toMatch(/foto|caminhao-estampa|\.jpg|gps|-12\.9/i);
  });

  it("fatia 5: fotos pendentes viram selo (5b: código repetido mostra a original — decidido no banco)", async () => {
    adminRpc.mockResolvedValueOnce({
      data: {
        codigo: "2345-678X", status: "emitida", data_hora: "2026-12-01T12:00:00Z", placa: "ABC1D23", peso_t: 18,
        temperatura_c: 160, ticket_balanca: "TK-1", lote: "L", usina: "U", traco: "D", cliente: "C", obra: "O",
        rodovia: "BR-116", km: 410, sentido: "norte", faixa: "faixa_a", retencao_destino: null, retencao_encerrada: false,
        localizacao: "conforme", localizacao_imprecisa: false, fotos_pendentes: true,
      },
      error: null,
    });
    expect(await getTicketPublico("2345-678X")).toMatchObject({ ok: true, ticket: { fotosPendentes: true } });
  });

  it("código válido sem carga = não encontrado", async () => {
    adminRpc.mockResolvedValue({ data: null, error: null });
    expect(await getTicketPublico("2345-678X")).toEqual({ ok: false, motivo: "nao_encontrado" });
  });

  it("T-250 6: mostra a situação da descarga (descarregada / recusada na pista) e nada além", async () => {
    const base = {
      codigo: "2345-678X", status: "emitida", data_hora: "2026-12-01T13:00:00Z", placa: "ABC1234", peso_t: 18,
      temperatura_c: 160, ticket_balanca: "TK", lote: "L", usina: "U", traco: "T", cliente: "C", obra: "O",
      rodovia: "BR-116", km: 410, sentido: "norte", faixa: "faixa_a",
    };
    adminRpc.mockResolvedValue({ data: { ...base, descarga_status: "registrada", descarga_data_hora: "2026-12-01T15:00:00Z" }, error: null });
    const r = await getTicketPublico("2345-678X");
    expect(r.ok && r.ticket.descarga).toEqual({ status: "registrada", dataHora: "2026-12-01T15:00:00Z" });
    adminRpc.mockResolvedValue({ data: { ...base, descarga_status: null }, error: null });
    const r2 = await getTicketPublico("2345-678X");
    expect(r2.ok && r2.ticket.descarga).toBeNull();
  });
});
