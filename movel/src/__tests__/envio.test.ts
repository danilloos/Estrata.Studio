import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CampoOp } from "@/lib/campo/protocolo";
import type { Api, Falha } from "../api";
import { enviarPendentes, esperando } from "../envio";
import { criarFila, podeEditar } from "../fila";
import { novaJanela } from "../janela";
import { criarSessao, telaDe, type Cofre } from "../sessao";

const EU = "00000000-0000-4000-8000-0000000000aa";
const ID = "00000000-0000-4000-8000-000000000001";
const op = { kind: "janela_dados", sondagemId: ID, registradoEm: "2026-12-30T12:00:00.000Z" } as unknown as CampoOp;
const falha = (codigo: Falha["codigo"]): Falha => ({ ok: false, codigo, erro: `falha ${codigo}` });
const memoria = (): Cofre => {
  let v: string | null = null;
  return { ler: async () => v, gravar: async (n) => void (v = n), apagar: async () => void (v = null) };
};
const api = { entrar: vi.fn<Api["entrar"]>(), pacote: vi.fn<Api["pacote"]>(), enviar: vi.fn<Api["enviar"]>(), sair: vi.fn<Api["sair"]>() };

async function preparar() {
  const sessao = criarSessao(memoria(), api);
  const fila = criarFila(memoria(), api);
  await fila.abrir();
  const { estado } = await sessao.entrar("a@exemplo.invalid", "x");
  await fila.guardar(EU, novaJanela(ID, { id: EU, rodovias: [] }, new Date(0)), [op]);
  return { sessao, fila, estado };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.entrar.mockResolvedValue({ ok: true, token: "tok" });
  api.enviar.mockResolvedValue({ ok: true, avisos: [] });
  api.sair.mockResolvedValue(undefined);
  api.pacote.mockResolvedValue({
    ok: true,
    pacote: { ok: true, serverNow: new Date().toISOString(), usuario: { id: EU, nome: "Fiscal" }, cliente: { nome: "Cliente", logoUrl: null }, concessoes: [], obras: [], equipamentos: [] },
  });
});

describe("rodada de envio", () => {
  it("com sinal, sobe o que espera", async () => {
    const { sessao, fila, estado } = await preparar();
    expect(esperando(fila, estado)).toBe(1);
    expect((await enviarPendentes(sessao, fila)).aviso).toBeNull();
    expect(esperando(fila, estado)).toBe(0);
  });

  it("sem sinal não tenta enviar, e o registro continua podendo ser corrigido", async () => {
    const { sessao, fila } = await preparar();
    api.pacote.mockResolvedValue(falha("rede"));
    expect((await enviarPendentes(sessao, fila)).aviso).toMatchObject({ codigo: "rede" });
    expect(api.enviar).not.toHaveBeenCalled();
    expect(podeEditar(fila.lista(EU)[0]!)).toBe(true);
  });

  it("sessão terminada no meio leva à tela de entrar, com o registro guardado", async () => {
    const { sessao, fila } = await preparar();
    api.enviar.mockResolvedValue(falha("unauthorized"));
    api.pacote.mockResolvedValueOnce(await api.pacote("tok")).mockResolvedValueOnce(falha("unauthorized"));
    const r = await enviarPendentes(sessao, fila);
    expect(telaDe(r.estado)).toBe("entrar");
    expect(fila.lista(EU)).toHaveLength(1);
  });

  it("sair do aplicativo não apaga o que não foi enviado", async () => {
    const { sessao, fila } = await preparar();
    await sessao.sair();
    expect(fila.lista(EU)).toHaveLength(1);
  });
});
