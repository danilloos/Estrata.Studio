import { describe, expect, it } from "vitest";
import {
  avisoContestacao,
  descreverEventoNc,
  mensagemErroContestacaoNc,
  rotuloContestacao,
  type ContestacaoNc,
  type EventoNc,
} from "../contestacao";

const c = (over: Partial<ContestacaoNc> = {}): ContestacaoNc => ({
  id: "c1", tarefa_id: "nc1", etapa_no_pedido: "analise_causa", texto: "O reparo não foi feito.", feito_por: "l1",
  feito_por_nome: "Leitor Um", feito_em: "2026-12-20T12:00:00Z", prazo: "2026-12-27", decisao: "pendente", respondido_por_nome: null,
  respondido_em: null, resposta: null, nc_nova_id: null, nc_nova_numero: null, ...over,
});

describe("rotuloContestacao", () => {
  it("NC em andamento é contestação; encerrada ou cancelada é pedido de reabertura", () => {
    expect(rotuloContestacao("aberta")).toBe("Contestação");
    expect(rotuloContestacao("verificacao_eficacia")).toBe("Contestação");
    expect(rotuloContestacao("encerrada")).toBe("Pedido de reabertura");
    expect(rotuloContestacao("cancelada")).toBe("Pedido de reabertura");
  });
});

describe("avisoContestacao", () => {
  it("sem pedido esperando não há aviso no cartão", () => {
    expect(avisoContestacao([], "2026-12-27")).toBeNull();
    expect(avisoContestacao([c({ decisao: "recusada" })], "2027-01-30")).toBeNull();
  });
  it("no dia do prazo ainda não venceu; no dia seguinte venceu", () => {
    expect(avisoContestacao([c()], "2026-12-27")).toEqual({ texto: "Contestação sem resposta", vencida: false });
    expect(avisoContestacao([c()], "2026-12-28")).toEqual({ texto: "Contestação com resposta vencida", vencida: true });
  });
  it("com mais de um pedido vale o de prazo mais curto", () => {
    const itens = [c({ id: "c2", prazo: "2027-01-10" }), c({ prazo: "2026-12-27", etapa_no_pedido: "encerrada" })];
    expect(avisoContestacao(itens, "2026-12-28")).toEqual({ texto: "Pedido de reabertura com resposta vencida", vencida: true });
  });
});

describe("descreverEventoNc", () => {
  const e = (over: Partial<EventoNc>): EventoNc => ({
    ordem: 1, evento: "etapa", quando: "2026-12-20T12:00:00Z", quem_nome: null, de_etapa: null, para_etapa: null, motivo: null,
    nc_id: null, nc_numero: null, ...over,
  });
  it("diz em palavras o que aconteceu", () => {
    expect(descreverEventoNc(e({ evento: "abertura", para_etapa: "aberta" }))).toBe("Aberta");
    expect(descreverEventoNc(e({ de_etapa: "aberta", para_etapa: "disposicao" }))).toMatch(/^Avançou para /);
    expect(descreverEventoNc(e({ de_etapa: "acao_corretiva", para_etapa: "analise_causa" }))).toMatch(/^Voltou para /);
    expect(descreverEventoNc(e({ de_etapa: "verificacao_eficacia", para_etapa: "encerrada" }))).toBe("Encerrada");
    expect(descreverEventoNc(e({ de_etapa: "aberta", para_etapa: "cancelada" }))).toBe("Cancelada");
    expect(descreverEventoNc(e({ evento: "nc_nova", nc_id: "x" }))).toBe("Outra NC foi aberta depois desta");
  });
});

describe("mensagemErroContestacaoNc", () => {
  it("a frase escrita pelo banco passa; o texto do Postgres nunca vai à tela", () => {
    expect(mensagemErroContestacaoNc({ code: "23514", message: "Você já tem um pedido sem resposta nesta NC." }, "x", "contestar")).toBe(
      "Você já tem um pedido sem resposta nesta NC."
    );
    expect(
      mensagemErroContestacaoNc({ code: "23514", message: 'new row for relation "nc_contestacao" violates check constraint' }, "x", "contestar")
    ).not.toMatch(/violates|relation/);
  });
  it("sem permissão, pedido repetido e banco antigo têm frase própria", () => {
    expect(mensagemErroContestacaoNc({ code: "42501", message: "x" }, "x", "contestar")).toMatch(/só quem acompanha a obra/i);
    expect(mensagemErroContestacaoNc({ code: "42501", message: "x" }, "x", "responder")).toMatch(/gestor da obra ou o administrador/i);
    expect(mensagemErroContestacaoNc({ code: "23505", message: "x" }, "x", "contestar")).toMatch(/já tem um pedido sem resposta/i);
    expect(mensagemErroContestacaoNc({ code: "PGRST202", message: "x" }, "x", "contestar")).toMatch(/ainda não recebeu/i);
  });
});
