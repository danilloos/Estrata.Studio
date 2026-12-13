import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  podeRegistrarSaida: vi.fn(),
  podeEncerrarRetencao: vi.fn(),
  usinaDe: vi.fn(),
  registrarSaida: vi.fn(),
  cancelarSaida: vi.fn(),
  indicarDestinoRetida: vi.fn(),
  encerrarRetencao: vi.fn(),
  notificarNcCargaRetida: vi.fn(),
  podeResolverConferencia: vi.fn(),
  resolverConferencia: vi.fn(),
}));

vi.mock("@/lib/tarefa/nc/queries", () => ({ notificarNcCargaRetida: h.notificarNcCargaRetida }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
const { revalidatePath, agendados } = vi.hoisted(() => ({ revalidatePath: vi.fn(), agendados: [] as (() => Promise<void>)[] }));
vi.mock("next/cache", () => ({ revalidatePath }));
// DECISÃO-84: o aviso da NC roda em after(), depois da resposta; o teste guarda o callback e roda à mão.
vi.mock("next/server", () => ({ after: (fn: () => Promise<void>) => { agendados.push(fn); } }));
async function rodarAgendados() {
  for (const fn of agendados.splice(0)) await fn();
}
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "user-1" }),
  podeRegistrarSaida: h.podeRegistrarSaida,
  podeEncerrarRetencao: h.podeEncerrarRetencao,
  podeResolverConferencia: h.podeResolverConferencia,
}));
vi.mock("../queries", () => ({
  usinaDe: h.usinaDe,
  registrarSaida: h.registrarSaida,
  cancelarSaida: h.cancelarSaida,
  indicarDestinoRetida: h.indicarDestinoRetida,
  encerrarRetencao: h.encerrarRetencao,
  resolverConferencia: h.resolverConferencia,
}));

import {
  cancelarSaidaAction,
  destinoRetidaAction,
  encerrarRetencaoAction,
  registrarSaidaAction,
  resolverConferenciaAction,
} from "../actions";

const U = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
const JPEG = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2])], "t.jpg", { type: "image/jpeg" });
const SVG = () => new File(["<svg/>"], "t.svg", { type: "image/jpeg" });

function form(campos: Record<string, string | File>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}
const base = {
  lote_id: U(1), caminhao_id: U(2), obra_id: U(3), termometro_id: U(4), rodovia: "BR-116", km: "410",
  sentido: "norte", faixa: "faixa_a", peso_t: "18", temperatura_c: "160", ticket_balanca: "TK-1",
};
/** 4b: toda saída leva a foto do caminhão estampada; T-260 (D14): a original não é mais enviada. */
const ok = { ...base, foto_caminhao: JPEG() };

beforeEach(() => {
  vi.clearAllMocks();
  agendados.length = 0;
  h.podeRegistrarSaida.mockResolvedValue(true);
  h.podeEncerrarRetencao.mockResolvedValue(true);
  h.usinaDe.mockResolvedValue("usina-1");
  h.registrarSaida.mockResolvedValue({ ok: true, id: "s-1", codigo: "2345-678X", status: "emitida", ncId: null });
  h.cancelarSaida.mockResolvedValue({ ok: true });
  h.indicarDestinoRetida.mockResolvedValue({ ok: true });
  h.encerrarRetencao.mockResolvedValue({ ok: true });
  h.resolverConferencia.mockResolvedValue({ ok: true });
});

describe("registrarSaidaAction", () => {
  it("confere a permissão pela usina do LOTE (mesma função do botão)", async () => {
    h.podeRegistrarSaida.mockResolvedValue(false);
    const r = await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG() }));
    expect(r).toMatchObject({ ok: false });
    expect(h.usinaDe).toHaveBeenCalledWith("lote_usinagem", U(1));
    expect(h.podeRegistrarSaida).toHaveBeenCalledWith("usina-1");
    expect(h.registrarSaida).not.toHaveBeenCalled();
  });

  it("foto do termômetro obrigatória e validada pelo conteúdo", async () => {
    expect(await registrarSaidaAction(null, form(ok))).toMatchObject({ ok: false, fieldErrors: { foto_termometro: expect.any(String) } });
    expect(await registrarSaidaAction(null, form({ ...ok, foto_termometro: SVG() }))).toMatchObject({ ok: false });
    expect(h.registrarSaida).not.toHaveBeenCalled();
  });

  it("campos inválidos voltam como erro de campo", async () => {
    const r = await registrarSaidaAction(null, form({ ...ok, peso_t: "0", foto_termometro: JPEG() }));
    expect(r).toMatchObject({ ok: false, fieldErrors: { peso_t: expect.any(String) } });
  });

  it("grava e devolve id, código e status", async () => {
    const r = await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG() }));
    expect(r).toEqual({ ok: true, id: "s-1", codigo: "2345-678X", status: "emitida" });
    expect(Object.keys(h.registrarSaida.mock.calls[0][1]).sort()).toEqual(["caminhao", "termometro"]);
    expect(h.registrarSaida.mock.calls[0][1]).toMatchObject({ termometro: { mime: "image/jpeg" }, caminhao: { mime: "image/jpeg" } });
    expect(h.registrarSaida.mock.calls[0][2]).toBeNull();
    expect(h.notificarNcCargaRetida).not.toHaveBeenCalled();
  });

  it("4b: foto do caminhão estampada obrigatória", async () => {
    const r1 = await registrarSaidaAction(null, form({ ...base, foto_termometro: JPEG() }));
    expect(r1).toMatchObject({ ok: false, fieldErrors: { foto_caminhao: expect.any(String) } });
    expect(h.registrarSaida).not.toHaveBeenCalled();
  });

  it("T-260 (D14): a original sem estampa de um cliente antigo é ignorada (não sobe)", async () => {
    const r = await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG(), foto_caminhao_original: JPEG() }));
    expect(r).toMatchObject({ ok: true });
    expect(Object.keys(h.registrarSaida.mock.calls[0][1]).sort()).toEqual(["caminhao", "termometro"]);
  });

  it("4b: GPS completo vai como número; parcial ou inválido é recusado", async () => {
    await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG(), gps_lat: "-12.97", gps_lng: "-38.5", gps_precisao_m: "8.5" }));
    expect(h.registrarSaida.mock.calls[0][2]).toEqual({ lat: -12.97, lng: -38.5, precisaoM: 8.5 });
    const r = await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG(), gps_lat: "95", gps_lng: "-38.5", gps_precisao_m: "8" }));
    expect(r).toMatchObject({ ok: false });
    const p = await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG(), gps_lat: "-12.97" }));
    expect(p).toMatchObject({ ok: false });
    expect(h.registrarSaida).toHaveBeenCalledTimes(1);
  });

  it("4b: NC de localização NOVA avisa gestores/admins (mesmo mecanismo); ocorrência em NC existente não avisa", async () => {
    h.registrarSaida.mockResolvedValue({
      ok: true, id: "s-3", codigo: "GPSA-AA4N", status: "emitida", ncId: null, ncNumero: null,
      localizacao: "fora", ncLocalizacao: { id: "nc-7", numero: "NC-2026-0007", nova: true },
    });
    await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG() }));
    await rodarAgendados();
    expect(h.notificarNcCargaRetida).toHaveBeenCalledWith({ ncId: "nc-7", numero: "NC-2026-0007" });
    h.notificarNcCargaRetida.mockClear();
    h.registrarSaida.mockResolvedValue({
      ok: true, id: "s-4", codigo: "GPSA-AA5K", status: "emitida", ncId: null, ncNumero: null,
      localizacao: "sem_gps", ncLocalizacao: { id: "nc-7", numero: "NC-2026-0007", nova: false },
    });
    await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG() }));
    expect(h.notificarNcCargaRetida).not.toHaveBeenCalled();
  });

  it("carga retida: avisa a NC pelo mecanismo da NC automática (DECISÃO-80); falha no aviso não desfaz a saída", async () => {
    h.registrarSaida.mockResolvedValue({ ok: true, id: "s-2", codigo: "ABCD-EFGZ", status: "retida", ncId: "nc-1", ncNumero: "NC-2026-0001" });
    h.notificarNcCargaRetida.mockRejectedValue(new Error("x"));
    const r = await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG() }));
    expect(r).toEqual({ ok: true, id: "s-2", codigo: "ABCD-EFGZ", status: "retida" });
    await rodarAgendados();
    expect(h.notificarNcCargaRetida).toHaveBeenCalledWith({ ncId: "nc-1", numero: "NC-2026-0001" });
  });

  it("DECISÃO-84: o aviso da NC fica FORA do caminho da resposta (after) — a action responde antes do e-mail", async () => {
    h.registrarSaida.mockResolvedValue({ ok: true, id: "s-2", codigo: "ABCD-EFGZ", status: "retida", ncId: "nc-1", ncNumero: "NC-2026-0001" });
    const r = await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG() }));
    expect(r).toMatchObject({ ok: true });
    expect(h.notificarNcCargaRetida).not.toHaveBeenCalled();
    expect(agendados).toHaveLength(1);
  });

  it("DECISÃO-84: um só render depois de gravar — a action não revalida /saidas (a tela navega para o ticket)", async () => {
    await registrarSaidaAction(null, form({ ...ok, foto_termometro: JPEG() }));
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("5b: chave do cliente, código do celular e troca de motorista feita sem sinal vão para a gravação", async () => {
    await registrarSaidaAction(null, form({
      ...ok, foto_termometro: JPEG(), saida_id: U(9), codigo: "FFNA-AA2C", motorista_nome: "Novo", motorista_whatsapp: "71988887777",
    }));
    expect(h.registrarSaida.mock.calls[0][0]).toMatchObject({
      saida_id: U(9), codigo: "FFNA-AA2C", motorista_nome: "Novo", motorista_whatsapp: "71988887777",
    });
  });

  it("DECISÃO-84: GPS com horário da leitura vai junto", async () => {
    await registrarSaidaAction(null, form({
      ...ok, foto_termometro: JPEG(), gps_lat: "-12.97", gps_lng: "-38.5", gps_precisao_m: "8", gps_lido_em: "2026-12-01T12:00:00.000Z",
    }));
    expect(h.registrarSaida.mock.calls[0][2]).toEqual({ lat: -12.97, lng: -38.5, precisaoM: 8, lidoEm: "2026-12-01T12:00:00.000Z" });
  });
});

describe("resolverConferenciaAction (fatia 5, DECISÃO-83)", () => {
  it("só gestor/admin pela usina da SAÍDA (podeResolverConferencia, mesma função do botão); justificativa obrigatória", async () => {
    h.podeResolverConferencia.mockResolvedValue(false);
    expect(await resolverConferenciaAction(null, form({ saida_id: U(5), decisao: "aceitar", justificativa: "ok" }))).toMatchObject({ ok: false });
    expect(h.podeResolverConferencia).toHaveBeenCalledWith("usina-1");
    expect(h.resolverConferencia).not.toHaveBeenCalled();
    h.podeResolverConferencia.mockResolvedValue(true);
    expect(await resolverConferenciaAction(null, form({ saida_id: U(5), decisao: "aceitar", justificativa: " " }))).toMatchObject({ ok: false });
    expect(await resolverConferenciaAction(null, form({ saida_id: U(5), decisao: "apagar", justificativa: "x" }))).toMatchObject({ ok: false });
    expect(await resolverConferenciaAction(null, form({ saida_id: U(5), decisao: "cancelar", justificativa: "Lote errado" }))).toEqual({ ok: true });
    expect(h.resolverConferencia).toHaveBeenCalledWith(U(5), "cancelar", "Lote errado");
  });
});

describe("cancelar / destino / encerrar", () => {
  it("cancelar exige motivo e a permissão pela usina da SAÍDA", async () => {
    expect(await cancelarSaidaAction(null, form({ saida_id: U(5), motivo: " " }))).toMatchObject({ ok: false });
    h.podeRegistrarSaida.mockResolvedValue(false);
    expect(await cancelarSaidaAction(null, form({ saida_id: U(5), motivo: "erro" }))).toMatchObject({ ok: false });
    expect(h.cancelarSaida).not.toHaveBeenCalled();
    h.podeRegistrarSaida.mockResolvedValue(true);
    expect(await cancelarSaidaAction(null, form({ saida_id: U(5), motivo: "erro" }))).toEqual({ ok: true });
    expect(h.usinaDe).toHaveBeenCalledWith("saida_carga", U(5));
  });

  it("destino da retida exige foto e observação", async () => {
    expect(await destinoRetidaAction(null, form({ saida_id: U(5), observacao: "voltou" }))).toMatchObject({ ok: false });
    expect(await destinoRetidaAction(null, form({ saida_id: U(5), observacao: "voltou", foto_destino: JPEG() }))).toEqual({ ok: true });
  });

  it("encerrar usa podeEncerrarRetencao", async () => {
    h.podeEncerrarRetencao.mockResolvedValue(false);
    expect(await encerrarRetencaoAction(null, form({ saida_id: U(5) }))).toMatchObject({ ok: false });
    expect(h.encerrarRetencao).not.toHaveBeenCalled();
    h.podeEncerrarRetencao.mockResolvedValue(true);
    expect(await encerrarRetencaoAction(null, form({ saida_id: U(5), observacao: "ok" }))).toEqual({ ok: true });
    expect(h.encerrarRetencao).toHaveBeenCalledWith(U(5), "ok");
  });
});
