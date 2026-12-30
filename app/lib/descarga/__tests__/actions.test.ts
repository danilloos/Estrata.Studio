import { describe, it, expect, vi, beforeEach } from "vitest";

const { q, auth, avisos } = vi.hoisted(() => ({
  q: {
    registrarDescarga: vi.fn(),
    consultarCarga: vi.fn(),
    resolverConferenciaDescarga: vi.fn(),
    cancelarDescarga: vi.fn(),
    encerrarRecusa: vi.fn(),
    indicarDestinoRecusada: vi.fn(),
    obraDaDescarga: vi.fn(),
    obraDaAplicacao: vi.fn(),
    fecharAplicacao: vi.fn(),
    reabrirAplicacao: vi.fn(),
    resolverAplicacaoPendente: vi.fn(),
    obraDaAplicacaoPendente: vi.fn(),
    ligarDescargaCarga: vi.fn(),
  },
  auth: {
    podeApontar: vi.fn(),
    podeConferirDescarga: vi.fn(),
    podeFecharAplicacao: vi.fn(),
    podeGerirAplicacao: vi.fn(),
    requireUser: vi.fn(),
  },
  avisos: { agendarAvisosNc: vi.fn() },
}));
vi.mock("../queries", () => q);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth", () => auth);
vi.mock("@/lib/carga/avisos", () => avisos);
vi.mock("@/lib/carga/foto", () => ({
  lerFotoSaida: async (fd: FormData, campo: string) =>
    fd.get(campo) instanceof File ? { foto: { file: fd.get(campo), mime: "image/jpeg" } } : { erro: "Tire a foto (obrigatória)." },
}));

import {
  consultarCargaAction,
  encerrarRecusaAction,
  fecharAplicacaoAction,
  ligarCargaAction,
  reabrirAplicacaoAction,
  registrarDescargaAction,
  resolverAplicacaoPendenteAction,
  resolverDescargaAction,
} from "../actions";

const OBRA = "22222222-2222-4222-8222-222222222222";
const DADOS = {
  descarga_id: "11111111-1111-4111-8111-111111111111",
  obra_id: OBRA,
  codigo: "K7M2-Q9T6",
  rodovia: "br-116", km: "410,05", faixa: "faixa_a", temperatura_c: "152",
  termometro_id: "33333333-3333-4333-8333-333333333333",
  aplicacao_id: "44444444-4444-4444-8444-444444444444",
  aplicacao_nova: null,
};
const foto = () => new File([new Uint8Array([0xff, 0xd8, 0xff])], "f.jpg", { type: "image/jpeg" });

function fdCom(dados: unknown, gps: unknown = null, comFotos = true): FormData {
  const fd = new FormData();
  fd.set("dados", JSON.stringify(dados));
  if (gps) fd.set("gps", JSON.stringify(gps));
  if (comFotos) {
    fd.set("foto_termometro", foto());
    fd.set("foto_descarga", foto());
  }
  return fd;
}

beforeEach(() => {
  for (const f of [...Object.values(q), ...Object.values(auth), ...Object.values(avisos)]) f.mockReset();
  auth.requireUser.mockResolvedValue({ id: "u" });
  auth.podeApontar.mockResolvedValue(true);
  auth.podeConferirDescarga.mockResolvedValue(true);
  auth.podeFecharAplicacao.mockResolvedValue(true);
  auth.podeGerirAplicacao.mockResolvedValue(true);
});

describe("registrarDescargaAction", () => {
  it("sem permissão de apontar na obra: não grava", async () => {
    auth.podeApontar.mockResolvedValue(false);
    const r = await registrarDescargaAction(null, fdCom(DADOS));
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/apontador/i) });
    expect(auth.podeApontar).toHaveBeenCalledWith(OBRA);
    expect(q.registrarDescarga).not.toHaveBeenCalled();
  });

  it("valida (km pt-BR, rodovia maiúscula), lê as 2 fotos e o GPS, e devolve o resultado", async () => {
    q.registrarDescarga.mockResolvedValue({ ok: true, id: DADOS.descarga_id, codigo: "K7M2-Q9T6", status: "registrada", nc: null, localizacao: "conforme", ncLocalizacao: null, aplicacaoId: DADOS.aplicacao_id, conferencia: [], replay: false });
    const r = await registrarDescargaAction(null, fdCom(DADOS, { lat: -12, lng: -38, precisaoM: 5 }));
    expect(r).toMatchObject({ ok: true, status: "registrada" });
    const [valores, fotos, gps] = q.registrarDescarga.mock.calls[0];
    expect(valores).toMatchObject({ km: 410.05, rodovia: "BR-116", temperatura_c: 152 });
    expect(Object.keys(fotos).sort()).toEqual(["descarga", "termometro"]);
    expect(gps).toMatchObject({ lat: -12, lng: -38, precisaoM: 5 });
    expect(avisos.agendarAvisosNc).toHaveBeenCalledWith([]);
  });

  it("recusada na pista e NC de localização nova: agenda os avisos das duas NCs", async () => {
    q.registrarDescarga.mockResolvedValue({ ok: true, id: "d", codigo: "K7M2-Q9T6", status: "recusada_pista", nc: { id: "nc-1", numero: "NC-1" }, localizacao: "fora", ncLocalizacao: { id: "nc-2", numero: "NC-2", nova: true }, aplicacaoId: null, conferencia: [], replay: false });
    await registrarDescargaAction(null, fdCom(DADOS));
    expect(avisos.agendarAvisosNc).toHaveBeenCalledWith([{ ncId: "nc-1", numero: "NC-1" }, { ncId: "nc-2", numero: "NC-2" }]);
  });

  it("sem foto: erro no campo, não grava", async () => {
    const r = await registrarDescargaAction(null, fdCom(DADOS, null, false));
    expect(r).toMatchObject({ ok: false, fieldErrors: { foto_termometro: expect.any(String), foto_descarga: expect.any(String) } });
    expect(q.registrarDescarga).not.toHaveBeenCalled();
  });

  it("dados inválidos (código fora do formato) = erro de validação", async () => {
    const r = await registrarDescargaAction(null, fdCom({ ...DADOS, codigo: "XX" }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { codigo: expect.any(String) } });
  });
});

describe("consultarCargaAction", () => {
  it("usa a obra informada com a permissão de apontar", async () => {
    q.consultarCarga.mockResolvedValue({ ok: false, error: "x" });
    auth.podeApontar.mockResolvedValue(false);
    const r = await consultarCargaAction("K7M2-Q9T6", OBRA);
    expect(r).toMatchObject({ ok: false });
    expect(q.consultarCarga).not.toHaveBeenCalled();
  });
});

describe("6b: fechar aplicação e ligar à carga", () => {
  it("fechar (0204, P6): permissão por podeFecharAplicacao(aplicação); área por comprimento × largura", async () => {
    q.fecharAplicacao.mockResolvedValue({ ok: true });
    const fd = new FormData();
    fd.set("aplicacao_id", DADOS.aplicacao_id);
    fd.set("comprimento_m", "100");
    fd.set("largura_m", "3,5");
    expect(await fecharAplicacaoAction(null, fd)).toEqual({ ok: true });
    expect(auth.podeFecharAplicacao).toHaveBeenCalledWith(DADOS.aplicacao_id);
    expect(auth.podeApontar).not.toHaveBeenCalled();
    expect(q.fecharAplicacao).toHaveBeenCalledWith(DADOS.aplicacao_id, 350);
  });

  it("fechar sem área nem medidas = erro de campo; sem permissão não chama", async () => {
    const fd = new FormData();
    fd.set("aplicacao_id", DADOS.aplicacao_id);
    expect(await fecharAplicacaoAction(null, fd)).toMatchObject({ ok: false, fieldErrors: { area_m2: expect.any(String) } });
    auth.podeFecharAplicacao.mockResolvedValue(false);
    fd.set("area_m2", "100");
    expect(await fecharAplicacaoAction(null, fd)).toMatchObject({ ok: false, error: expect.stringMatching(/abriu/i) });
    expect(q.fecharAplicacao).not.toHaveBeenCalled();
  });

  it("reabrir (0204, P5): só quem gere a aplicação, com justificativa obrigatória", async () => {
    q.obraDaAplicacao.mockResolvedValue(OBRA);
    q.reabrirAplicacao.mockResolvedValue({ ok: true });
    const fd = new FormData();
    fd.set("aplicacao_id", DADOS.aplicacao_id);
    expect(await reabrirAplicacaoAction(null, fd)).toMatchObject({ ok: false, fieldErrors: { justificativa: expect.any(String) } });
    fd.set("justificativa", "  Área medida errada  ");
    expect(await reabrirAplicacaoAction(null, fd)).toEqual({ ok: true });
    expect(auth.podeGerirAplicacao).toHaveBeenCalledWith(OBRA);
    expect(q.reabrirAplicacao).toHaveBeenCalledWith(DADOS.aplicacao_id, "Área medida errada");
    q.reabrirAplicacao.mockClear();
    auth.podeGerirAplicacao.mockResolvedValue(false);
    expect(await reabrirAplicacaoAction(null, fd)).toMatchObject({ ok: false, error: expect.stringMatching(/gestor/i) });
    expect(q.reabrirAplicacao).not.toHaveBeenCalled();
  });

  it("decidir cadastro manual pendente (0204): só podeGerirAplicacao da obra; decisão e justificativa obrigatórias", async () => {
    q.resolverAplicacaoPendente.mockResolvedValue({ ok: true });
    q.obraDaAplicacaoPendente.mockResolvedValue(OBRA);
    const fd = new FormData();
    fd.set("pendente_id", DADOS.aplicacao_id);
    fd.set("decisao", "aceitar");
    expect(await resolverAplicacaoPendenteAction(null, fd)).toMatchObject({ ok: false, fieldErrors: { justificativa: expect.any(String) } });
    fd.set("justificativa", "Conferi com a obra");
    expect(await resolverAplicacaoPendenteAction(null, fd)).toEqual({ ok: true });
    expect(auth.podeGerirAplicacao).toHaveBeenCalledWith(OBRA);
    expect(q.resolverAplicacaoPendente).toHaveBeenCalledWith(DADOS.aplicacao_id, "aceitar", "Conferi com a obra");
    q.resolverAplicacaoPendente.mockClear();
    auth.podeGerirAplicacao.mockResolvedValue(false);
    expect(await resolverAplicacaoPendenteAction(null, fd)).toMatchObject({ ok: false });
    expect(q.resolverAplicacaoPendente).not.toHaveBeenCalled();
  });

  it("ligar: só com podeConferirDescarga da obra da descarga", async () => {
    q.obraDaDescarga.mockResolvedValue(OBRA);
    q.ligarDescargaCarga.mockResolvedValue({ ok: true, status: "registrada" });
    const fd = new FormData();
    fd.set("descarga_id", DADOS.descarga_id);
    fd.set("codigo", "K7M2-Q9T6");
    expect(await ligarCargaAction(null, fd)).toEqual({ ok: true });
    expect(auth.podeConferirDescarga).toHaveBeenCalledWith(OBRA);
    auth.podeConferirDescarga.mockResolvedValue(false);
    expect(await ligarCargaAction(null, fd)).toMatchObject({ ok: false });
    expect(q.ligarDescargaCarga).toHaveBeenCalledTimes(1);
  });
});

describe("conferência (gestor/admin)", () => {
  it("resolver: a permissão é pela obra DA DESCARGA com podeConferirDescarga", async () => {
    q.obraDaDescarga.mockResolvedValue(OBRA);
    auth.podeConferirDescarga.mockResolvedValue(false);
    const fd = new FormData();
    fd.set("descarga_id", DADOS.descarga_id);
    fd.set("decisao", "aceitar");
    fd.set("justificativa", "ok");
    const r = await resolverDescargaAction(null, fd);
    expect(auth.podeConferirDescarga).toHaveBeenCalledWith(OBRA);
    expect(r).toMatchObject({ ok: false });
    expect(q.resolverConferenciaDescarga).not.toHaveBeenCalled();
  });

  it("encerrar recusa com permissão chama a query", async () => {
    q.obraDaDescarga.mockResolvedValue(OBRA);
    q.encerrarRecusa.mockResolvedValue({ ok: true });
    const fd = new FormData();
    fd.set("descarga_id", DADOS.descarga_id);
    const r = await encerrarRecusaAction(null, fd);
    expect(r).toEqual({ ok: true });
    expect(q.encerrarRecusa).toHaveBeenCalledWith(DADOS.descarga_id, null);
  });
});
