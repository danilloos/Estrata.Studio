import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CampoOp } from "@/lib/campo/protocolo";
import type { Api, Envio, Falha } from "../api";
import { novaFicha } from "../ficha";
import { criarFila, frase, podeEditar, situacaoDe } from "../fila";
import { novaJanela } from "../janela";
import type { Cofre } from "../sessao";

const G = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const EU = G(8);
const OUTRO = G(9);
const janela = (n: number, registradoEm = "2026-12-30T12:00:00.000Z") =>
  ({ kind: "janela_dados", sondagemId: G(n), registradoEm, codigoProvisorio: `J-AB12-${n}` }) as unknown as CampoOp;
const concluir = (n: number): CampoOp => ({ kind: "testemunho_concluir", sondagemId: G(n), extraidoEm: "2026-12-30T12:10:00.000Z" });
const foto = (n: number, f: number): Envio => ({ kind: "foto", id: G(f), sondagemId: G(n), tipo: "foto", uri: `file:///fotos/${f}.jpg` });
const falha = (codigo: Falha["codigo"], erro = `falha ${codigo}`): Falha => ({ ok: false, codigo, erro });

let guardado: string | null;
const cofre: Cofre = {
  ler: async () => guardado,
  gravar: async (v) => {
    guardado = v;
  },
  apagar: async () => {
    guardado = null;
  },
};
const enviar = vi.fn<Api["enviar"]>();
const AGORA = new Date("2026-12-30T13:00:00.000Z");
const nova = async () => {
  const f = criarFila(cofre, { enviar }, () => AGORA);
  await f.abrir();
  return f;
};
const idDe = (op: Envio) => ("fichaId" in op ? op.fichaId : op.sondagemId);
const form = (id: string) => novaJanela(id, { id: G(7), rodovias: [] }, new Date(0));
const salvar = (f: ReturnType<typeof criarFila>, quem: string, ops: Envio[]) => f.guardar(quem, form(idDe(ops[0]!)), ops);
const subir = (f: Awaited<ReturnType<typeof nova>>, hora = AGORA) => f.enviar("tok", EU, () => hora);

beforeEach(() => {
  vi.resetAllMocks();
  guardado = null;
  enviar.mockResolvedValue({ ok: true, codigo: "AM-000007", avisos: [] });
});

describe("fila de envio", () => {
  it("o registro continua no aparelho depois de fechar o aplicativo", async () => {
    await salvar(await nova(), EU, [janela(1)]);
    const r = (await nova()).lista(EU);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: G(1), criadoEm: AGORA.toISOString() });
    expect(situacaoDe(r[0]!)).toBe("espera");
  });

  it("rascunho fica guardado e não sobe; pronto, sobe", async () => {
    const f = await nova();
    await f.guardar(EU, { ...form(G(1)), km: "12+3" });
    await subir(f);
    expect(enviar).not.toHaveBeenCalled();
    const r = (await nova()).lista(EU)[0]!;
    expect(situacaoDe(r)).toBe("rascunho");
    expect(r.form).toMatchObject({ km: "12+3" });
    await salvar(f, EU, [janela(1)]);
    await subir(f);
    expect(f.lista(EU).map(situacaoDe)).toEqual(["enviado"]);
  });

  it("ficha de ensaio sobe, sobrevive ao aplicativo fechado e, enviada, manda corrigir no site", async () => {
    const f = await nova();
    const obra = { id: G(6), nome: "Obra", concessaoId: null, ensaios: ["FE04" as const], limites: {}, tracos: [], fe02: [] };
    const ficha = { kind: "ficha_dados", fichaId: G(1), registradoEm: "2026-12-30T12:00:00.000Z", codigoProvisorio: "F-222222" } as unknown as CampoOp;
    await f.guardar(EU, novaFicha(G(1), obra, "FE04", new Date(0), {}), [ficha]);
    const depois = await nova();
    expect(depois.lista(EU)).toHaveLength(1);
    await subir(depois);
    expect(enviar).toHaveBeenCalledTimes(1);
    const r = depois.lista(EU)[0]!;
    expect(podeEditar(r)).toBe(false);
    expect(frase(r)).toBe("Enviado. Para corrigir, use o site.");
  });

  it("reabrir um registro que ainda espera o tira da fila até a pessoa terminar", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    await f.guardar(EU, form(G(1)));
    await subir(f);
    expect(enviar).not.toHaveBeenCalled();
  });

  it("apagar vale para o que ainda pode ser corrigido, nunca para o que já saiu", async () => {
    const f = await nova();
    await f.guardar(EU, form(G(1)));
    await f.apagar(G(1));
    expect(f.lista(EU)).toEqual([]);
    await salvar(f, EU, [janela(2)]);
    await subir(f);
    await expect(f.apagar(G(2))).rejects.toThrow();
    expect(f.lista(EU)).toHaveLength(1);
  });

  it("envia na ordem em que foi feito e guarda o código definitivo", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1), concluir(1)]);
    await salvar(f, EU, [janela(2)]);
    expect(await subir(f)).toBeNull();
    expect(enviar.mock.calls.map(([op]) => [op.kind, idDe(op)])).toEqual([
      ["janela_dados", G(1)],
      ["testemunho_concluir", G(1)],
      ["janela_dados", G(2)],
    ]);
    expect(f.lista(EU).map(situacaoDe)).toEqual(["enviado", "enviado"]);
    expect(f.lista(EU)[0]!.codigo).toBe("AM-000007");
    await subir(f);
    expect(enviar).toHaveBeenCalledTimes(3);
  });

  it("a foto sobe depois do registro; se cair no meio, só ela sobe de novo", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1), foto(1, 4), foto(1, 5)]);
    enviar.mockResolvedValueOnce({ ok: true, codigo: "AM-000007", avisos: [] }).mockResolvedValueOnce(falha("rede"));
    expect(await subir(f)).toMatchObject({ codigo: "rede" });
    expect(situacaoDe(f.lista(EU)[0]!)).toBe("espera");

    // A resposta da foto não traz código: o do registro continua.
    enviar.mockResolvedValue({ ok: true, avisos: [] });
    const depois = await nova();
    await subir(depois);
    expect(enviar.mock.calls.map(([op]) => (op.kind === "foto" ? op.id : op.kind))).toEqual(["janela_dados", G(4), G(4), G(5)]);
    expect(depois.lista(EU)[0]).toMatchObject({ codigo: "AM-000007" });
    expect(situacaoDe(depois.lista(EU)[0]!)).toBe("enviado");
  });

  it("diz quais fotos ainda são precisas no aparelho, de todas as pessoas, e nada antes de ler o cofre", async () => {
    const com = (n: number, f: number) => ({ ...form(G(n)), fotos: [{ id: G(f), tiradaEm: AGORA.toISOString() }] });
    const f = await nova();
    await f.guardar(EU, com(1, 4), [janela(1), foto(1, 4)]);
    await f.guardar(EU, com(2, 5), [], "Fiscal");
    await f.guardar(OUTRO, com(3, 6));
    expect(f.fotosEmUso()).toEqual([G(4), G(5), G(6)]);
    expect(f.naoEnviados().map((r) => r.usuarioNome)).toEqual(["", "Fiscal", ""]);
    await subir(f);
    expect(f.fotosEmUso()).toEqual([G(5), G(6)]);
    expect(f.naoEnviados().map((r) => r.id)).toEqual([G(2), G(3)]);
    expect(criarFila(cofre, { enviar }).fotosEmUso()).toBeNull();
  });

  it("sem resposta: para a rodada, prende a edição e reenvia o mesmo conteúdo depois", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    await salvar(f, EU, [janela(2)]);
    enviar.mockResolvedValueOnce(falha("rede"));
    expect(await subir(f)).toMatchObject({ codigo: "rede" });
    expect(enviar).toHaveBeenCalledTimes(1);

    const [um, dois] = (await nova()).lista(EU);
    expect(podeEditar(um!)).toBe(false);
    expect(podeEditar(dois!)).toBe(true);
    await expect(salvar(f, EU, [janela(1, "2026-12-30T12:30:00.000Z")])).rejects.toThrow();

    await subir(f);
    expect(f.lista(EU).map(situacaoDe)).toEqual(["enviado", "enviado"]);
  });

  it("a trava de edição já está gravada quando o envio sai", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    enviar.mockImplementationOnce(async () => {
      expect(JSON.parse(guardado!)[0].semResposta).toBe(true);
      return { ok: true, avisos: [] };
    });
    await subir(f);
    expect(enviar).toHaveBeenCalledTimes(1);
  });

  it("correção salva no instante em que a rodada começa é a que sobe", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    const correcao = salvar(f, EU, [janela(1, "2026-12-30T12:30:00.000Z")]);
    const rodada = subir(f);
    await Promise.all([correcao, rodada]);
    expect(enviar.mock.calls[0]![0]).toMatchObject({ registradoEm: "2026-12-30T12:30:00.000Z" });
  });

  it("recusa definitiva não apaga: mostra o motivo, libera a edição e não bloqueia os outros", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    await salvar(f, EU, [janela(2)]);
    enviar.mockResolvedValueOnce(falha("validation", "Informe a rodovia"));
    expect(await subir(f)).toBeNull();
    const [um, dois] = f.lista(EU);
    expect(um).toMatchObject({ recusa: "Informe a rodovia" });
    expect([situacaoDe(um!), situacaoDe(dois!)]).toEqual(["recusado", "enviado"]);
    expect(podeEditar(um!)).toBe(true);

    await subir(f);
    expect(enviar).toHaveBeenCalledTimes(2);
    await f.tentarDeNovo(G(1));
    await subir(f);
    expect(situacaoDe(f.lista(EU)[0]!)).toBe("enviado");
  });

  it("corrigir um registro recusado o devolve à fila, no mesmo lugar", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    enviar.mockResolvedValueOnce(falha("validation"));
    await subir(f);
    await salvar(f, EU, [janela(1, "2026-12-30T12:30:00.000Z")]);
    expect(f.lista(EU)).toHaveLength(1);
    await subir(f);
    expect(enviar.mock.calls.at(-1)![0]).toMatchObject({ registradoEm: "2026-12-30T12:30:00.000Z" });
  });

  it("falha do servidor num registro deixa este esperando e segue com os outros", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    await salvar(f, EU, [janela(2)]);
    enviar.mockResolvedValueOnce(falha("server_error"));
    expect(await subir(f)).toMatchObject({ codigo: "server_error" });
    expect(f.lista(EU).map(situacaoDe)).toEqual(["espera", "enviado"]);
  });

  it.each(["unauthorized", "aceite"] as const)("%s para a rodada sem recusar o registro", async (codigo) => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    await salvar(f, EU, [janela(2)]);
    enviar.mockResolvedValue(falha(codigo));
    expect(await subir(f)).toMatchObject({ codigo });
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(f.lista(EU).map(situacaoDe)).toEqual(["espera", "espera"]);
  });

  it("relógio do celular adiantado: a hora do registro não passa da hora do servidor", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1, "2026-12-30T15:00:00.000Z")]);
    await subir(f, new Date("2026-12-30T12:45:00.000Z"));
    expect(enviar.mock.calls[0]![0]).toMatchObject({ registradoEm: "2026-12-30T12:45:00.000Z" });
  });

  it("relógio adiantado: a extração e o fechamento do furo também não passam da hora do servidor", async () => {
    const f = await nova();
    await salvar(f, EU, [{ kind: "testemunho_concluir", sondagemId: G(1), extraidoEm: "2026-12-30T12:10:00.000Z", tapadoEm: "2026-12-30T15:00:00.000Z", tapamentoMaterial: "x" }]);
    await subir(f, new Date("2026-12-30T12:45:00.000Z"));
    expect(enviar.mock.calls[0]![0]).toMatchObject({ extraidoEm: "2026-12-30T12:10:00.000Z", tapadoEm: "2026-12-30T12:45:00.000Z" });
  });

  it("outra pessoa no mesmo celular não vê nem envia o que não é dela", async () => {
    const f = await nova();
    await salvar(f, OUTRO, [janela(1)]);
    expect(f.lista(EU)).toEqual([]);
    await subir(f);
    expect(enviar).not.toHaveBeenCalled();
    expect(f.lista(OUTRO)).toHaveLength(1);
  });

  it("duas rodadas ao mesmo tempo não enviam duas vezes, e o que entra no meio não se perde", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    let soltar!: () => void;
    enviar.mockImplementationOnce(() => new Promise((ok) => (soltar = () => ok({ ok: true, avisos: [] }))));
    const a = subir(f);
    const b = subir(f);
    await vi.waitFor(() => expect(enviar).toHaveBeenCalledTimes(1));
    await salvar(f, EU, [janela(2)]);
    soltar();
    await Promise.all([a, b]);
    expect(f.lista(EU).map((r) => r.id)).toEqual([G(1), G(2)]);
    expect(situacaoDe(f.lista(EU)[0]!)).toBe("enviado");
  });

  it("o que não se consegue ler nunca é gravado por cima", async () => {
    guardado = "{quebrado";
    const f = criarFila(cofre, { enviar }, () => AGORA);
    await expect(f.abrir()).rejects.toThrow();
    await expect(salvar(f, EU, [janela(1)])).rejects.toThrow();
    expect(guardado).toBe("{quebrado");
  });

  it("falha ao gravar no aparelho aparece para quem salvou, e a fila segue valendo", async () => {
    const f = await nova();
    const gravar = vi.spyOn(cofre, "gravar").mockRejectedValueOnce(new Error("cheio"));
    await expect(salvar(f, EU, [janela(1)])).rejects.toThrow("cheio");
    expect(f.lista(EU)).toEqual([]);
    await salvar(f, EU, [janela(1)]);
    expect(f.lista(EU)).toHaveLength(1);
    gravar.mockRestore();
  });

  it("enviado some da lista depois de 7 dias; o que não foi enviado fica", async () => {
    const f = await nova();
    await salvar(f, EU, [janela(1)]);
    await subir(f);
    await salvar(f, EU, [janela(2)]);
    const depois = criarFila(cofre, { enviar }, () => new Date("2027-01-07T00:00:00.000Z"));
    await depois.abrir();
    expect(depois.lista(EU).map((r) => r.id)).toEqual([G(2)]);
  });
});
