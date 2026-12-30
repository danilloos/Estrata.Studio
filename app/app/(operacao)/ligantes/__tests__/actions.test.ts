import { describe, it, expect, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({
  requireUser: vi.fn(),
  podeGerir: vi.fn(),
  podeReceber: vi.fn(),
  podeMarcar: vi.fn(),
  usinaDoAlvo: vi.fn(),
  q: {
    abrirConta: vi.fn(),
    criarPedido: vi.fn(),
    marcarACaminho: vi.fn(),
    confirmarChegada: vi.fn(),
    corrigirChegada: vi.fn(),
    anularChegada: vi.fn(),
    encerrarPedido: vi.fn(),
    cancelarEntrega: vi.fn(),
    definirMinimo: vi.fn(),
    medirTanque: vi.fn(),
    calcularMedicao: vi.fn(),
    registrarSaidaDireta: vi.fn(),
    anularSaidaDireta: vi.fn(),
    decidirMedicao: vi.fn(),
    anularMedicao: vi.fn(),
  },
  revalidate: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({
  requireUser: h.requireUser,
  podeGerirLigante: h.podeGerir,
  podeReceberLigante: h.podeReceber,
  podeMarcarLigante: h.podeMarcar,
}));
vi.mock("@/lib/ligante_conta/queries", () => ({ usinaDoAlvo: h.usinaDoAlvo, ...h.q }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); } }));
vi.mock("next/cache", () => ({ revalidatePath: h.revalidate }));

import {
  abrirContaAction,
  anularMedicaoAction,
  anularSaidaDiretaAction,
  calcularMedicaoAction,
  cancelarEntregaAction,
  confirmarChegadaAction,
  corrigirChegadaAction,
  criarPedidoAction,
  decidirMedicaoAction,
  definirMinimoAction,
  encerrarPedidoAction,
  marcarACaminhoAction,
  registrarMedicaoAction,
  registrarSaidaDiretaAction,
} from "../actions";

const ID = "00000000-0000-4000-8000-000000000001";
const USINA = "00000000-0000-4000-8000-0000000000a1";
const pedido = { usinaId: USINA, liganteId: ID, obraId: ID, fornecedorId: ID, toneladas: "120", previstoPara: "", observacao: "" };
const chegada = { alvo: "entrega", id: ID, peso: "29,6", notaNumero: "131", notaSerie: "1", tanqueId: "", chegouEm: "2026-12-16T09:20" };
const correcao = { entregaId: ID, peso: "29,6", notaNumero: "131", notaSerie: "1", tanqueId: "", chegouEm: "2026-12-16T09:20", motivo: "peso errado" };
const medicao = { contaId: ID, medidoEm: "2026-12-16T07:30", tanques: [{ tanqueId: ID, volume: "70", temperatura: "150", toneladas: "68,2" }], total: "", observacao: "" };
const saida = { contaId: ID, obraId: ID, toneladas: "3,5", saiuEm: "2026-12-16T09:20", observacao: "" };

beforeEach(() => {
  vi.clearAllMocks();
  h.requireUser.mockResolvedValue({ id: "u1" });
  h.podeGerir.mockResolvedValue(true);
  h.podeReceber.mockResolvedValue(true);
  h.podeMarcar.mockResolvedValue(true);
  h.usinaDoAlvo.mockResolvedValue(USINA);
  for (const f of Object.values(h.q)) f.mockResolvedValue({ ok: true });
});

/** Quem pode o quê: a função de papel de cada ação, a mesma do botão. */
const CASOS: [string, () => Promise<{ ok: boolean; error?: string }>, "podeGerir" | "podeReceber" | "podeMarcar", keyof typeof h.q][] = [
  ["criar pedido", () => criarPedidoAction(pedido), "podeGerir", "criarPedido"],
  ["marcar a caminho", () => marcarACaminhoAction({ pedidoId: ID, toneladas: "30" }), "podeMarcar", "marcarACaminho"],
  ["confirmar chegada", () => confirmarChegadaAction(chegada), "podeReceber", "confirmarChegada"],
  ["corrigir chegada", () => corrigirChegadaAction({ ...correcao, anular: false }), "podeGerir", "corrigirChegada"],
  ["anular chegada", () => corrigirChegadaAction({ entregaId: ID, anular: true, motivo: "engano" }), "podeGerir", "anularChegada"],
  ["encerrar pedido", () => encerrarPedidoAction({ pedidoId: ID, motivo: "fornecedor cancelou" }), "podeGerir", "encerrarPedido"],
  ["cancelar entrega", () => cancelarEntregaAction({ entregaId: ID, motivo: "caminhão quebrou" }), "podeGerir", "cancelarEntrega"],
  ["definir mínimo", () => definirMinimoAction({ contaId: ID, toneladas: "40" }), "podeGerir", "definirMinimo"],
  ["registrar medição", () => registrarMedicaoAction(medicao), "podeReceber", "medirTanque"],
  ["registrar saída direta", () => registrarSaidaDiretaAction(saida), "podeReceber", "registrarSaidaDireta"],
  ["anular saída direta", () => anularSaidaDiretaAction({ saidaId: ID, motivo: "engano" }), "podeGerir", "anularSaidaDireta"],
  ["decidir a diferença", () => decidirMedicaoAction({ medicaoId: ID, decisao: "ajustar", diferencaT: -2.1, motivo: "perda" }), "podeGerir", "decidirMedicao"],
  ["anular medição", () => anularMedicaoAction({ medicaoId: ID, motivo: "régua errada" }), "podeGerir", "anularMedicao"],
];

describe.each(CASOS)("%s", (_nome, agir, funcao, gravar) => {
  it("quem pode grava e as telas são atualizadas", async () => {
    expect(await agir()).toEqual({ ok: true });
    expect(h.q[gravar]).toHaveBeenCalledTimes(1);
    expect(h[funcao]).toHaveBeenCalledWith(USINA);
    expect(h.revalidate).toHaveBeenCalledWith("/ligantes", "layout");
  });

  it("quem não pode recebe a frase de papel e nada é gravado", async () => {
    h[funcao].mockResolvedValue(false);
    const r = await agir();
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/papel|gestor|operador/i);
    expect(h.q[gravar]).not.toHaveBeenCalled();
    expect(h.revalidate).not.toHaveBeenCalled();
  });

  it("exige a sessão antes de tudo", async () => {
    h.requireUser.mockRejectedValue(new Error("sem sessão"));
    await expect(agir()).rejects.toThrow("sem sessão");
    expect(h.q[gravar]).not.toHaveBeenCalled();
  });

  it("alvo que a sessão não vê (pedido, entrega ou conta fora do alcance) é recusado", async () => {
    if (gravar === "criarPedido") return; // a usina vem do formulário e o banco confere o alcance
    h.usinaDoAlvo.mockResolvedValue(null);
    const r = await agir();
    expect(r).toEqual({ ok: false, error: "Registro não encontrado ou sem permissão. Atualize a página." });
    expect(h.q[gravar]).not.toHaveBeenCalled();
  });
});

describe("abrir conta sem pedido", () => {
  const conta = { usinaId: USINA, liganteId: ID };

  it("o gestor da usina abre e vai para a conta, onde registra a primeira medição", async () => {
    h.q.abrirConta.mockResolvedValue({ ok: true, id: "c9" });
    await expect(abrirContaAction(conta)).rejects.toThrow("REDIRECT:/ligantes/c9");
    expect(h.podeGerir).toHaveBeenCalledWith(USINA);
    expect(h.revalidate).toHaveBeenCalledWith("/ligantes", "layout");
  });

  it("quem não gere, dado inválido e recusa do banco: a frase volta e a tela não muda", async () => {
    h.podeGerir.mockResolvedValue(false);
    expect((await abrirContaAction(conta)).ok).toBe(false);
    expect(await abrirContaAction({ ...conta, liganteId: "" })).toMatchObject({ ok: false, fieldErrors: { liganteId: "Escolha o ligante." } });
    expect(h.q.abrirConta).not.toHaveBeenCalled();
    h.podeGerir.mockResolvedValue(true);
    h.q.abrirConta.mockResolvedValue({ ok: false, error: "Usina não encontrada." });
    expect(await abrirContaAction(conta)).toEqual({ ok: false, error: "Usina não encontrada." });
    expect(h.revalidate).not.toHaveBeenCalled();
  });
});

describe("validação e resposta", () => {
  it("dado inválido volta com o erro de campo, sem consultar papel nem gravar", async () => {
    const r = await confirmarChegadaAction({ ...chegada, notaNumero: "" });
    expect(r).toMatchObject({ ok: false, fieldErrors: { notaNumero: "Informe o número da nota fiscal." } });
    expect(h.podeReceber).not.toHaveBeenCalled();
    expect(h.q.confirmarChegada).not.toHaveBeenCalled();
  });

  it("entrega a caminho: o alvo vem do pedido da entrega; do pedido aberto, do pedido", async () => {
    await confirmarChegadaAction({ ...chegada, alvo: "pedido" });
    expect(h.usinaDoAlvo).toHaveBeenLastCalledWith({ pedidoId: ID });
    await confirmarChegadaAction(chegada);
    expect(h.usinaDoAlvo).toHaveBeenLastCalledWith({ entregaId: ID });
  });

  it("erro num tanque volta com o endereço do campo dele", async () => {
    const r = await registrarMedicaoAction({ ...medicao, tanques: [medicao.tanques[0], { ...medicao.tanques[0], volume: "" }] });
    expect(r).toMatchObject({ ok: false, error: "Verifique os campos.", fieldErrors: { "tanques.1.volume": expect.any(String) } });
    expect(h.q.medirTanque).not.toHaveBeenCalled();
  });

  it("os valores chegam ao banco já convertidos", async () => {
    await confirmarChegadaAction(chegada);
    expect(h.q.confirmarChegada).toHaveBeenCalledWith({ alvo: "entrega", id: ID, peso: 29.6, notaNumero: "131", notaSerie: "1", tanqueId: null, chegouEm: "2026-12-16T09:20:00-03:00", densidade20: null });
    await definirMinimoAction({ contaId: ID, toneladas: "" });
    expect(h.q.definirMinimo).toHaveBeenCalledWith({ contaId: ID, toneladas: null });
  });

  it("recusa do banco volta como está, sem atualizar as telas", async () => {
    h.q.encerrarPedido.mockResolvedValue({ ok: false, error: "Este pedido já foi encerrado." });
    expect(await encerrarPedidoAction({ pedidoId: ID, motivo: "x" })).toEqual({ ok: false, error: "Este pedido já foi encerrado." });
    expect(h.revalidate).not.toHaveBeenCalled();
  });
});

describe("calcularMedicaoAction: prévia, sem gravar", () => {
  const entrada = { contaId: ID, medidoEm: "2026-12-16T07:30", tanques: [{ tanqueId: ID, volume: "40", temperatura: "160" }] };

  it("devolve a conta do banco e não atualiza as telas", async () => {
    h.q.calcularMedicao.mockResolvedValue({ ok: true, tanques: [] });
    expect(await calcularMedicaoAction(entrada)).toEqual({ ok: true, tanques: [] });
    expect(h.q.calcularMedicao).toHaveBeenCalledWith({ contaId: ID, medidoEm: "2026-12-16T07:30:00-03:00", tanques: [{ tanqueId: ID, volume: 40, temperatura: 160 }] });
    expect(h.revalidate).not.toHaveBeenCalled();
  });

  it("sem sessão, sem papel ou com dado inválido não chega ao banco", async () => {
    h.podeReceber.mockResolvedValue(false);
    expect((await calcularMedicaoAction(entrada)).ok).toBe(false);
    expect(await calcularMedicaoAction({ ...entrada, medidoEm: "" })).toEqual({ ok: false, error: "Informe a data e a hora da medição." });
    h.requireUser.mockRejectedValue(new Error("sem sessão"));
    await expect(calcularMedicaoAction(entrada)).rejects.toThrow("sem sessão");
    expect(h.q.calcularMedicao).not.toHaveBeenCalled();
  });
});
