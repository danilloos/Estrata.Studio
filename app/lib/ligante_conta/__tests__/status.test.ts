import { describe, expect, it } from "vitest";
import { ROTULO_PEDIDO, STATUS_ENTREGA, STATUS_PEDIDO, opcoesDeChegada } from "../status";
import type { ContaVista, EntregaVista, PedidoVista } from "../schema";

const entrega = (id: string, extra: Partial<EntregaVista> = {}): EntregaVista => ({
  id, previstaT: 30, situacao: "a_caminho", recebimento: null, comNota: false, ...extra,
});
const pedido = (numero: number, extra: Partial<PedidoVista> = {}): PedidoVista => ({
  id: `p${numero}`, numero, obraId: "o1", obraNome: "Obra Norte", fornecedorNome: "Fornecedor Exemplo", quantidadeT: 120, previstoPara: null, observacao: null,
  criadoEm: "2026-12-02T10:00:00Z", encerradoEm: null, encerradoMotivo: null, situacao: "pedido", recebidoT: 0, aCaminhoT: 0, faltaT: 120, entregas: [], ...extra,
});
const conta = (pedidos: PedidoVista[]): ContaVista => ({
  id: "c1", usinaId: "u1", usinaNome: "Usina Exemplo", liganteId: "l1", liganteNome: "CAP 50/70", digitaToneladas: false, minimoT: null, aCaminhoT: 0, tanques: [{ id: "t1", codigo: "T1" }], pedidos, saldo: null,
});

describe("rótulos", () => {
  it("toda situação do pedido tem rótulo e amostra; a lista tem as cinco", () => {
    const cinco = ["pedido", "a_caminho", "recebido_em_parte", "recebido", "encerrado"];
    expect(Object.keys(ROTULO_PEDIDO)).toEqual(cinco);
    expect(Object.keys(STATUS_PEDIDO)).toEqual(cinco);
    expect(Object.keys(STATUS_ENTREGA).sort()).toEqual(["a_caminho", "cancelada", "recebida"]);
  });
});

describe("opcoesDeChegada", () => {
  it("entregas a caminho primeiro, depois pedidos abertos sem caminhão marcado", () => {
    const c = conta([
      pedido(15),
      pedido(12, { situacao: "a_caminho", aCaminhoT: 30, entregas: [entrega("e1")] }),
    ]);
    const o = opcoesDeChegada([c]);
    expect(o.map((x) => [x.alvo, x.id])).toEqual([["entrega", "e1"], ["pedido", "p15"]]);
    expect(o[0]).toMatchObject({ titulo: "Pedido 12, CAP 50/70", detalhe: "Usina Exemplo. 30\u00a0t a caminho", tanques: [{ id: "t1", codigo: "T1" }] });
    expect(o[1]).toMatchObject({ titulo: "Pedido 15, CAP 50/70", detalhe: "Usina Exemplo. Aberto, sem caminhão marcado" });
  });

  it("leva o saldo da conta, para mostrar antes e depois; conta não aberta leva nulo", () => {
    const aberta = { ...conta([pedido(15)]), saldo: { saldoT: 96.2, ultima: null, massaSemDescontoT: 0 } };
    expect(opcoesDeChegada([aberta])[0].saldoT).toBe(96.2);
    expect(opcoesDeChegada([conta([pedido(15)])])[0].saldoT).toBeNull();
  });

  it("pedido com caminhão a caminho não aparece como pedido aberto (o banco recusa)", () => {
    const o = opcoesDeChegada([conta([pedido(12, { situacao: "a_caminho", entregas: [entrega("e1"), entrega("e2")] })])]);
    expect(o.map((x) => x.id)).toEqual(["e1", "e2"]);
  });

  it("não lista encerrado, entrega cancelada, entrega já recebida nem chegada anulada", () => {
    const c = conta([
      pedido(1, { situacao: "encerrado", encerradoEm: "2026-12-05T10:00:00Z" }),
      pedido(2, {
        situacao: "recebido_em_parte",
        entregas: [
          entrega("c", { situacao: "cancelada" }),
          entrega("r", { situacao: "recebida", recebimento: { numero: 1, pesoT: 30, anulado: false, notaNumero: "9", notaSerie: "1", tanqueId: null, chegouEm: "2026-12-08T10:00:00Z", densidade20: null } }),
        ],
      }),
      // chegada anulada conta como a caminho no banco: não dá para receber direto do pedido, e só o gestor corrige
      pedido(3, {
        situacao: "a_caminho",
        entregas: [entrega("a", { situacao: "a_caminho", recebimento: { numero: 2, pesoT: 0, anulado: true, notaNumero: "9", notaSerie: "1", tanqueId: null, chegouEm: "2026-12-08T10:00:00Z", densidade20: null } })],
      }),
    ]);
    expect(opcoesDeChegada([c]).map((x) => [x.alvo, x.id])).toEqual([["pedido", "p2"]]);
  });

  it("pedido já recebido por completo sai da lista; caminhão a mais entra depois de marcado a caminho", () => {
    expect(opcoesDeChegada([conta([pedido(4, { situacao: "recebido", recebidoT: 120, faltaT: 0 })])])).toEqual([]);
    const comCaminhao = pedido(4, { situacao: "a_caminho", recebidoT: 120, faltaT: 0, entregas: [entrega("extra")] });
    expect(opcoesDeChegada([conta([comCaminhao])]).map((x) => x.id)).toEqual(["extra"]);
  });

  it("entrega com nota leva comNota e o detalhe 'com nota fiscal'", () => {
    const c = conta([pedido(12, { situacao: "a_caminho", entregas: [entrega("e1", { comNota: true }), entrega("e2")] })]);
    const [comNota, semNota] = opcoesDeChegada([c]);
    expect(comNota).toMatchObject({ id: "e1", comNota: true, detalhe: "Usina Exemplo. 30 t a caminho, com nota fiscal" });
    expect(semNota).toMatchObject({ id: "e2", comNota: false, detalhe: "Usina Exemplo. 30 t a caminho" });
    expect(opcoesDeChegada([conta([pedido(15)])])[0].comNota).toBe(false);
  });

  it("sem pedido aberto, a lista é vazia", () => {
    expect(opcoesDeChegada([conta([])])).toEqual([]);
  });
});
