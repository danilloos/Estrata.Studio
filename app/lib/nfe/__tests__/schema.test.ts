import { describe, it, expect } from "vitest";
import {
  NFE_FORM_SCHEMA,
  GRAVAR_ARQUIVO_NFE_SCHEMA,
  buildInsertPayload,
  NFE_FILTER_VALUES,
  isNfeFilterValue,
  msgEmitenteSemCadastro,
  msgFornecedorNaoHomologado,
  msgSemPedidoEmAberto,
  msgDestinatarioFora,
  avisoQuantidadeAcima,
  rotuloPedidoNota,
  MSG_LISTA_CNPJ_VAZIA,
  MSG_DESTINATARIO_SEM_CNPJ,
  MSG_CONFIRMAR_DESTINATARIO,
  AVISO_CAMINHAO_SEM_NOTA,
} from "../schema";

/**
 * Testes do schema zod da NF-e (T-11).
 * Cobre: campos obrigatórios, tipos, validações (UUID, datas, números),
 * opcionais aceitando "" / undefined, e helpers (buildInsertPayload,
 * filtros, typeguards).
 */
describe("NFE_FORM_SCHEMA", () => {
  const valid = {
    numero: "000.123.456",
    data_nf: "2026-07-14",
    fornecedor_id: "11111111-1111-1111-1111-111111111111",
    pedido_id: "550e8400-e29b-41d4-a716-446655440000",
    quantidade_t: 19.2,
  };

  it("aceita payload mínimo válido (só obrigatórios)", () => {
    const r = NFE_FORM_SCHEMA.safeParse(valid);
    expect(r.success).toBe(true);
  });

  it("aceita payload completo com opcionais", () => {
    const r = NFE_FORM_SCHEMA.safeParse({
      ...valid,
      local_entrega_id: "22222222-2222-2222-2222-222222222222",
      data_chegada: "2026-07-15",
      valor_unitario: 750.5,
      ensaios: "Laudo cap",
      observacao: "Confere com pedido",
    });
    expect(r.success).toBe(true);
  });

  it("rejeita número vazio", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, numero: "" });
    expect(r.success).toBe(false);
  });

  it("rejeita número muito longo (>50)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, numero: "x".repeat(51) });
    expect(r.success).toBe(false);
  });

  it("rejeita data_nf em formato brasileiro (dd/mm/aaaa)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, data_nf: "14/07/2026" });
    expect(r.success).toBe(false);
  });

  it("rejeita data_nf inválida (mês 13)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, data_nf: "2026-13-01" });
    expect(r.success).toBe(false);
  });

  it("rejeita pedido_id não-UUID", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, pedido_id: "abc" });
    expect(r.success).toBe(false);
  });

  it("exige o pedido, com a frase de escolher o pedido", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, pedido_id: "" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("Escolha o pedido de ligante desta nota.");
  });

  it("ligante e usina saem do formulário: vêm do pedido", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, ligante_id: "abc", usina_id: "abc" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data).not.toHaveProperty("ligante_id");
      expect(r.data).not.toHaveProperty("usina_id");
    }
  });

  it("rejeita quantidade_t = 0", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, quantidade_t: 0 });
    expect(r.success).toBe(false);
  });

  it("rejeita quantidade_t negativa", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, quantidade_t: -5 });
    expect(r.success).toBe(false);
  });

  it("rejeita quantidade_t com string (deve vir number)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({
      ...valid,
      quantidade_t: "19.2" as unknown as number,
    });
    expect(r.success).toBe(false);
  });

  it("aceita valor_unitario undefined (opcional)", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid });
    expect(r.success).toBe(true);
  });

  it("rejeita valor_unitario negativo mesmo sendo opcional", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, valor_unitario: -10 });
    expect(r.success).toBe(false);
  });

  it("fornecedor_id vazio é recusado: o fornecedor é obrigatório", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, fornecedor_id: "" });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("Escolha o fornecedor.");
  });

  it("trata string vazia em ensaios como undefined", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid, ensaios: "" });
    expect(r.success).toBe(true);
  });

  it("rejeita ensaios > 2000 caracteres", () => {
    const r = NFE_FORM_SCHEMA.safeParse({
      ...valid,
      ensaios: "x".repeat(2001),
    });
    expect(r.success).toBe(false);
  });

  it("aceita data_chegada undefined", () => {
    const r = NFE_FORM_SCHEMA.safeParse({ ...valid });
    expect(r.success).toBe(true);
  });

  it("rejeita data_chegada em formato brasileiro", () => {
    const r = NFE_FORM_SCHEMA.safeParse({
      ...valid,
      data_chegada: "14/07/2026",
    });
    expect(r.success).toBe(false);
  });
});

describe("buildInsertPayload", () => {
  it("constrói payload com status 'rascunho' e obra_id fornecido", () => {
    const values = {
      numero: "NF-1",
      data_nf: "2026-07-14",
      pedido_id: "550e8400-e29b-41d4-a716-446655440000",
      quantidade_t: 19.2,
      fornecedor_id: "11111111-1111-1111-1111-111111111111",
      local_entrega_id: undefined,
      data_chegada: undefined,
      valor_unitario: undefined,
      ensaios: undefined,
      observacao: undefined,
    };
    const p = buildInsertPayload(values, "obra-123");
    expect(p.obra_id).toBe("obra-123");
    expect(p.status).toBe("rascunho");
    expect(p.pedido_id).toBe("550e8400-e29b-41d4-a716-446655440000");
    expect(p).not.toHaveProperty("ligante_id");
    expect(p.local_entrega_id).toBeNull();
    expect(p.data_chegada).toBeNull();
    expect(p.ensaios).toBeNull();
    expect(p.observacao).toBeNull();
  });

  it("preserva opcionais quando preenchidos", () => {
    const p = buildInsertPayload(
      {
        numero: "NF-2",
        data_nf: "2026-07-14",
        pedido_id: "550e8400-e29b-41d4-a716-446655440000",
        quantidade_t: 10,
        fornecedor_id: "11111111-1111-1111-1111-111111111111",
        local_entrega_id: "22222222-2222-2222-2222-222222222222",
        data_chegada: "2026-07-15",
        valor_unitario: 500.5,
        ensaios: "Laudo",
        observacao: "ok",
      },
      "proj-123"
    );
    expect(p.fornecedor_id).toBe("11111111-1111-1111-1111-111111111111");
    expect(p.valor_unitario).toBe(500.5);
    expect(p.ensaios).toBe("Laudo");
  });
});

describe("NfeFilterValue", () => {
  it("NFE_FILTER_VALUES contém 'todos' + 4 status canônicos", () => {
    expect(NFE_FILTER_VALUES).toEqual([
      "todos",
      "rascunho",
      "pendente",
      "valido",
      "bloqueado",
    ]);
  });

  it("isNfeFilterValue aceita 'todos' e status canônicos", () => {
    expect(isNfeFilterValue("todos")).toBe(true);
    expect(isNfeFilterValue("rascunho")).toBe(true);
    expect(isNfeFilterValue("valido")).toBe(true);
  });

  it("isNfeFilterValue rejeita status inválido", () => {
    expect(isNfeFilterValue("concluida")).toBe(false);
    expect(isNfeFilterValue("")).toBe(false);
  });
});

describe("GRAVAR_ARQUIVO_NFE_SCHEMA (nota ligada ao pedido)", () => {
  const PEDIDO = "550e8400-e29b-41d4-a716-446655440000";
  const base = { acao: "criar" as const, hash: "a".repeat(64), quantidade_t: 30.5 };

  it("criar exige o pedido, com a frase de escolher o pedido", () => {
    const r = GRAVAR_ARQUIVO_NFE_SCHEMA.safeParse(base);
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].message).toBe("Escolha o pedido de ligante desta nota.");
  });

  it("criar com pedido e quantidade vale; ligante e usina não fazem mais parte do corpo", () => {
    const r = GRAVAR_ARQUIVO_NFE_SCHEMA.safeParse({ ...base, pedido_id: PEDIDO, ligante_id: "x", usina_id: "y" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data).not.toHaveProperty("ligante_id");
      expect(r.data).not.toHaveProperty("usina_id");
    }
  });

  it("pedido que não é UUID é recusado", () => {
    expect(GRAVAR_ARQUIVO_NFE_SCHEMA.safeParse({ ...base, pedido_id: "abc" }).success).toBe(false);
  });

  it("completar não exige pedido; a confirmação do destinatário é booleana e opcional", () => {
    const r = GRAVAR_ARQUIVO_NFE_SCHEMA.safeParse({ acao: "completar", hash: "a".repeat(64), nota_id: PEDIDO, destinatario_confirmado: true });
    expect(r.success).toBe(true);
    expect(GRAVAR_ARQUIVO_NFE_SCHEMA.safeParse({ ...base, pedido_id: PEDIDO, destinatario_confirmado: "sim" }).success).toBe(false);
  });
});

describe("frases da nota ligada ao pedido", () => {
  it("cada frase da tela diz o que a especificação manda", () => {
    expect(msgEmitenteSemCadastro("11.222.333/0001-81")).toBe(
      "O emitente desta nota (CNPJ 11.222.333/0001-81) não está no cadastro de fornecedores. Peça ao administrador da empresa para cadastrar e homologar o fornecedor; depois envie a nota de novo."
    );
    expect(msgFornecedorNaoHomologado("Distribuidora Exemplo")).toBe(
      "O fornecedor Distribuidora Exemplo não está homologado para ligante. Só o administrador da empresa homologa fornecedor."
    );
    expect(msgSemPedidoEmAberto("Distribuidora Exemplo")).toBe(
      "Não há pedido de ligante em aberto para Distribuidora Exemplo nesta obra. Peça ao gestor para fazer o pedido; depois envie a nota de novo."
    );
    expect(MSG_LISTA_CNPJ_VAZIA).toBe("A empresa ainda não tem CNPJ aceito como destinatário. Peça ao administrador para cadastrar em Minha empresa.");
    expect(msgDestinatarioFora("11.444.777/0001-61")).toBe(
      "O CNPJ do destinatário (11.444.777/0001-61) não está na lista de CNPJ aceitos da empresa. A nota não pode ser gravada."
    );
    expect(MSG_DESTINATARIO_SEM_CNPJ).toBe("A nota não traz o CNPJ do destinatário. Confira se é uma nota para a empresa.");
    expect(MSG_CONFIRMAR_DESTINATARIO).toBe("Confirme o destinatário: a razão social da nota é diferente da cadastrada.");
    expect(avisoQuantidadeAcima("35", "30")).toBe("A quantidade da nota (35) passa do que falta entregar no pedido (30). Pode gravar; confira com o gestor.");
    expect(AVISO_CAMINHAO_SEM_NOTA).toBe(
      "Este pedido já tem caminhão marcado a caminho sem nota. Se for este caminhão, peça ao gestor para cancelar aquela marcação."
    );
  });

  it("rótulo do pedido: número, ligante, usina e o que falta", () => {
    const p = { numero: 7, liganteNome: "CAP 50/70", usinaNome: "Usina Alfa", faltaT: 30.5 } as Parameters<typeof rotuloPedidoNota>[0];
    expect(rotuloPedidoNota(p)).toBe("Pedido 7 · CAP 50/70 · Usina Alfa · falta 30,5 t");
  });
});
