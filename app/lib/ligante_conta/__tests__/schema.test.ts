import { describe, expect, it } from "vitest";
import {
  ANULACAO_SCHEMA,
  A_CAMINHO_SCHEMA,
  CANCELAMENTO_SCHEMA,
  CHEGADA_SCHEMA,
  CORRECAO_SCHEMA,
  ENCERRAMENTO_SCHEMA,
  MINIMO_SCHEMA,
  PEDIDO_SCHEMA,
} from "../schema";

const ID = "00000000-0000-4000-8000-000000000001";
const ID2 = "00000000-0000-4000-8000-000000000002";
const msg = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues[0]?.message;

describe("PEDIDO_SCHEMA", () => {
  const base = { usinaId: ID, liganteId: ID, obraId: ID, fornecedorId: ID, toneladas: "120,5", previstoPara: "2026-12-20", observacao: "" };

  it("aceita o formulário e converte toneladas com vírgula, data vazia e observação vazia viram nulo", () => {
    expect(PEDIDO_SCHEMA.parse(base)).toMatchObject({ toneladas: 120.5, previstoPara: "2026-12-20", observacao: null });
    expect(PEDIDO_SCHEMA.parse({ ...base, previstoPara: "", observacao: "  urgente " })).toMatchObject({ previstoPara: null, observacao: "urgente" });
  });

  it("recusa toneladas zero, negativas, em branco, com letra ou com mais de 3 casas", () => {
    for (const t of ["0", "-1", "", "abc", "1,2345", "10000000"]) {
      expect(PEDIDO_SCHEMA.safeParse({ ...base, toneladas: t }).success, t).toBe(false);
    }
  });

  it("pede usina, ligante, obra e fornecedor escolhidos", () => {
    for (const campo of ["usinaId", "liganteId", "obraId", "fornecedorId"]) {
      expect(PEDIDO_SCHEMA.safeParse({ ...base, [campo]: "" }).success, campo).toBe(false);
    }
  });

  it("recusa data que não existe e observação com mais de 500 caracteres", () => {
    expect(PEDIDO_SCHEMA.safeParse({ ...base, previstoPara: "2026-13-45" }).success).toBe(false);
    expect(PEDIDO_SCHEMA.safeParse({ ...base, observacao: "x".repeat(501) }).success).toBe(false);
  });
});

describe("A_CAMINHO_SCHEMA", () => {
  it("pede o pedido e as toneladas do caminhão", () => {
    expect(A_CAMINHO_SCHEMA.parse({ pedidoId: ID, toneladas: "30" })).toEqual({ pedidoId: ID, toneladas: 30 });
    expect(A_CAMINHO_SCHEMA.safeParse({ pedidoId: ID, toneladas: "0" }).success).toBe(false);
    expect(A_CAMINHO_SCHEMA.safeParse({ pedidoId: "", toneladas: "30" }).success).toBe(false);
  });
});

describe("CHEGADA_SCHEMA", () => {
  const base = { alvo: "entrega", id: ID, peso: "29,6", notaNumero: " 131 ", tanqueId: ID2, chegouEm: "2026-12-16T09:20" };

  it("aceita, apara a nota e devolve a hora de Brasília como instante", () => {
    expect(CHEGADA_SCHEMA.parse(base)).toEqual({
      alvo: "entrega",
      id: ID,
      peso: 29.6,
      notaNumero: "131",
      tanqueId: ID2,
      chegouEm: "2026-12-16T09:20:00-03:00",
      densidade20: null,
    });
  });

  it("a densidade a 20 °C é opcional, aceita kg/m³ ou g/cm³ e tem limite", () => {
    expect(CHEGADA_SCHEMA.parse({ ...base, densidade20: "" }).densidade20).toBeNull();
    expect(CHEGADA_SCHEMA.parse({ ...base, densidade20: "1.010" }).densidade20).toBe(1010);
    expect(CHEGADA_SCHEMA.parse({ ...base, densidade20: "1010,5" }).densidade20).toBe(1010.5);
    expect(CHEGADA_SCHEMA.parse({ ...base, densidade20: "1,0105" }).densidade20).toBe(1010.5);
    for (const ruim of ["850", "1200", "abc"]) expect(msg(CHEGADA_SCHEMA.safeParse({ ...base, densidade20: ruim })), ruim).toBe("Informe a densidade a 20 °C em kg/m³, entre 900 e 1.100.");
  });

  it("o tanque é opcional", () => {
    expect(CHEGADA_SCHEMA.parse({ ...base, tanqueId: "" }).tanqueId).toBeNull();
  });

  it("o número da nota é obrigatório e vai até 60 caracteres", () => {
    expect(msg(CHEGADA_SCHEMA.safeParse({ ...base, notaNumero: "  " }))).toBe("Informe o número da nota fiscal.");
    expect(CHEGADA_SCHEMA.safeParse({ ...base, notaNumero: "9".repeat(61) }).success).toBe(false);
  });

  it("a chegada sempre leva data e hora, e não pode ser no futuro", () => {
    expect(msg(CHEGADA_SCHEMA.safeParse({ ...base, chegouEm: "" }))).toBe("Informe a data e a hora da chegada.");
    expect(CHEGADA_SCHEMA.safeParse({ ...base, chegouEm: "2026-12-16" }).success).toBe(false);
    expect(msg(CHEGADA_SCHEMA.safeParse({ ...base, chegouEm: "2999-01-01T10:00" }))).toBe("A data e a hora não podem estar no futuro.");
  });

  it("peso maior que zero; alvo só entrega ou pedido", () => {
    expect(CHEGADA_SCHEMA.safeParse({ ...base, peso: "0" }).success).toBe(false);
    expect(CHEGADA_SCHEMA.parse({ ...base, alvo: "pedido" }).alvo).toBe("pedido");
    expect(CHEGADA_SCHEMA.safeParse({ ...base, alvo: "nota" }).success).toBe(false);
  });
});

describe("CORRECAO_SCHEMA e ANULACAO_SCHEMA", () => {
  const dados = { entregaId: ID, peso: "29,6", notaNumero: "131", tanqueId: "", chegouEm: "2026-12-16T09:20", motivo: " digitei o peso errado " };

  it("corrigir pede os dados da chegada e o motivo", () => {
    expect(CORRECAO_SCHEMA.parse(dados)).toMatchObject({ entregaId: ID, peso: 29.6, tanqueId: null, motivo: "digitei o peso errado" });
    expect(msg(CORRECAO_SCHEMA.safeParse({ ...dados, motivo: " " }))).toBe("Escreva o motivo da correção.");
    expect(CORRECAO_SCHEMA.safeParse({ ...dados, motivo: "x".repeat(501) }).success).toBe(false);
  });

  it("anular pede só a entrega e o motivo", () => {
    expect(ANULACAO_SCHEMA.parse({ entregaId: ID, motivo: "nota lançada por engano" })).toEqual({ entregaId: ID, motivo: "nota lançada por engano" });
    expect(ANULACAO_SCHEMA.safeParse({ entregaId: ID, motivo: "" }).success).toBe(false);
  });
});

describe("encerrar, cancelar e mínimo", () => {
  it("encerrar o pedido e cancelar a entrega pedem o motivo escrito", () => {
    expect(ENCERRAMENTO_SCHEMA.parse({ pedidoId: ID, motivo: " fornecedor cancelou " })).toEqual({ pedidoId: ID, motivo: "fornecedor cancelou" });
    expect(ENCERRAMENTO_SCHEMA.safeParse({ pedidoId: ID, motivo: "" }).success).toBe(false);
    expect(CANCELAMENTO_SCHEMA.parse({ entregaId: ID, motivo: "caminhão quebrou" })).toEqual({ entregaId: ID, motivo: "caminhão quebrou" });
    expect(CANCELAMENTO_SCHEMA.safeParse({ entregaId: ID, motivo: "x".repeat(501) }).success).toBe(false);
  });

  it("mínimo: número maior ou igual a zero; vazio desliga o aviso", () => {
    expect(MINIMO_SCHEMA.parse({ contaId: ID, toneladas: "40,5" })).toEqual({ contaId: ID, toneladas: 40.5 });
    expect(MINIMO_SCHEMA.parse({ contaId: ID, toneladas: "0" }).toneladas).toBe(0);
    expect(MINIMO_SCHEMA.parse({ contaId: ID, toneladas: " " }).toneladas).toBeNull();
    expect(MINIMO_SCHEMA.safeParse({ contaId: ID, toneladas: "-1" }).success).toBe(false);
    expect(MINIMO_SCHEMA.safeParse({ contaId: ID, toneladas: "abc" }).success).toBe(false);
  });
});
