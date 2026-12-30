import { describe, it, expect } from "vitest";
import {
  AUTOR_DECISAO_NEUTRO,
  AUTOR_DECISAO_SISTEMA,
  autorDaDecisao,
  dataHoraDaDecisao,
  mensagemSemDecisoes,
  rotuloDaSituacao,
} from "../decisao";

const UUID = "11111111-2222-3333-4444-555555555555";

describe("autorDaDecisao", () => {
  it("mostra o nome quando quem lê pode ver o usuário", () => {
    expect(autorDaDecisao({ origem: "usuario", feito_por: UUID, feito_por_nome: "Maria Souza" })).toBe("Maria Souza");
  });
  it("usa rótulo neutro quando o nome não veio (nunca id nem e-mail)", () => {
    const r = autorDaDecisao({ origem: "usuario", feito_por: UUID, feito_por_nome: null });
    expect(r).toBe(AUTOR_DECISAO_NEUTRO);
    expect(r).not.toContain(UUID);
  });
  it("origem sistema mostra Sistema, mesmo que haja nome", () => {
    expect(autorDaDecisao({ origem: "sistema", feito_por: null, feito_por_nome: null })).toBe(AUTOR_DECISAO_SISTEMA);
  });
});

describe("dataHoraDaDecisao", () => {
  it("formata em horário de Brasília, não no fuso do servidor", () => {
    // 01:30 UTC de 02/08 = 22:30 de 01/08 em Brasília
    expect(dataHoraDaDecisao("2031-08-02T01:30:00Z")).toBe("01/08/2031 22:30");
  });
  it("texto inválido volta como está", () => {
    expect(dataHoraDaDecisao("ontem")).toBe("ontem");
  });
});

describe("rotuloDaSituacao", () => {
  it("usa os rótulos da constante de status", () => {
    expect(rotuloDaSituacao("em_ensaio")).toBe("Em ensaio");
    expect(rotuloDaSituacao("reprovado")).toBe("Reprovado");
  });
  it("valor desconhecido volta como está", () => {
    expect(rotuloDaSituacao("outro")).toBe("outro");
  });
});

describe("mensagemSemDecisoes", () => {
  it("diz desde quando o registro começou (data de Brasília)", () => {
    expect(mensagemSemDecisoes("2031-08-02T01:30:00Z")).toBe("Nenhuma decisão registrada desde 01/08/2031.");
  });
  it("sem data conhecida não inventa uma", () => {
    expect(mensagemSemDecisoes(null)).toBe("Nenhuma decisão registrada ainda.");
  });
});
