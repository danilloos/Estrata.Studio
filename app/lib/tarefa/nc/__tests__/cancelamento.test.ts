import { describe, it, expect } from "vitest";
import { estadoPedidoParaUsuario, mensagemErroCancelamentoNc, type PedidoCancelamentoNc } from "../cancelamento";

const pedido: PedidoCancelamentoNc = {
  id: "p1",
  tarefa_id: "t1",
  categoria: "erro_digitacao",
  motivo: "Digitei errado.",
  evidencia: "Planilha 4.",
  nc_duplicada_id: null,
  nc_duplicada_numero: null,
  solicitado_por: "u1",
  solicitado_por_nome: "Ana",
  solicitado_em: "2026-12-26T10:00:00Z",
  decisao: "pendente",
  decidido_por_nome: null,
  decidido_em: null,
  nota_decisao: null,
};

describe("estadoPedidoParaUsuario (0230)", () => {
  it("quem pediu só pode retirar e vê que outra pessoa precisa conferir", () => {
    expect(estadoPedidoParaUsuario(pedido, "u1", true, 2)).toEqual({ tipo: "solicitante", haOutroDecisor: true });
  });
  it("solicitante sem outra pessoa para conferir: diz isso com clareza", () => {
    expect(estadoPedidoParaUsuario(pedido, "u1", true, 0)).toEqual({ tipo: "solicitante", haOutroDecisor: false });
  });
  it("outro gestor ou admin decide", () => {
    expect(estadoPedidoParaUsuario(pedido, "u2", true, 1)).toEqual({ tipo: "decisor" });
  });
  it("quem não gerencia NC só lê", () => {
    expect(estadoPedidoParaUsuario(pedido, "u3", false, 1)).toEqual({ tipo: "leitor" });
  });
  it("sem pedido pendente não há ação", () => {
    expect(estadoPedidoParaUsuario({ ...pedido, decisao: "recusado" }, "u2", true, 1)).toEqual({ tipo: "nenhum" });
    expect(estadoPedidoParaUsuario(null, "u2", true, 1)).toEqual({ tipo: "nenhum" });
  });
});

describe("mensagemErroCancelamentoNc (0230)", () => {
  it("42501 ao pedir: sem permissão nesta obra", () => {
    expect(mensagemErroCancelamentoNc({ code: "42501", message: "x" }, "Falha.", "pedir")).toBe(
      "Você não tem permissão para pedir o cancelamento de NC nesta obra."
    );
  });
  it("42501 ao decidir: sem permissão nesta obra ou quem pediu não confirma", () => {
    const m = mensagemErroCancelamentoNc({ code: "42501", message: "x" }, "Falha.", "decidir");
    expect(m).toMatch(/sem permissão nesta obra/i);
    expect(m).toMatch(/quem pediu o cancelamento não o confirma/i);
  });
  it("42501 ao retirar: só quem pediu retira", () => {
    expect(mensagemErroCancelamentoNc({ code: "42501", message: "x" }, "Falha.", "retirar")).toMatch(/só quem pediu/i);
  });
  it("nenhuma frase de permissão cita RLS", () => {
    for (const c of ["pedir", "decidir", "retirar"] as const) {
      expect(mensagemErroCancelamentoNc({ code: "42501", message: "x" }, "Falha.", c)).not.toMatch(/rls|row-level/i);
    }
  });
  it("duplicado: já existe pedido", () => {
    expect(mensagemErroCancelamentoNc({ code: "23505", message: "x" }, "Falha.")).toMatch(/já existe um pedido/i);
  });
  it("checagem: devolve a frase do banco, que já vem em português", () => {
    expect(mensagemErroCancelamentoNc({ code: "23514", message: "Informe o motivo do cancelamento." }, "Falha.")).toBe(
      "Informe o motivo do cancelamento."
    );
  });
  it("checagem que não veio da função do pedido (CHECK de tabela): frase fixa, nunca o texto do Postgres", () => {
    const m = mensagemErroCancelamentoNc(
      { code: "23514", message: 'new row for relation "nc_cancelamento_pedido" violates check constraint "nc_pedido_motivo_len"' },
      "Falha."
    );
    expect(m).not.toMatch(/relation|constraint|nc_pedido/i);
    expect(m).toMatch(/limite|revise/i);
  });
  it("checagem sem texto: frase fixa", () => {
    expect(mensagemErroCancelamentoNc({ code: "23514", message: "" }, "Falha.")).not.toBe("");
  });
  it("função ausente: banco ainda não recebeu a atualização", () => {
    expect(mensagemErroCancelamentoNc({ code: "42883", message: "x" }, "Falha.")).toMatch(/banco ainda não recebeu/i);
    expect(mensagemErroCancelamentoNc({ code: "PGRST202", message: "x" }, "Falha.")).toMatch(/banco ainda não recebeu/i);
  });
  it("outro erro: o texto de reserva", () => {
    expect(mensagemErroCancelamentoNc({ code: "XX000", message: "boom" }, "Falha.")).toBe("Falha.");
  });
});
