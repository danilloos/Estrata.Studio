import { describe, expect, it } from "vitest";
import type { NcCard } from "../queries";
import {
  CRITERIO_AVANCO_NC,
  contarIndicadores,
  destinoDoArraste,
  diasEmAberto,
  filtrarNcs,
  idCelula,
  iniciais,
  isAgrupamentoNc,
  montarRaias,
  prazoEmPalavras,
} from "../quadro";
import { ETAPAS_NC } from "../status";

const HOJE = "2026-12-27";
const nc = (id: string, over: Partial<NcCard> = {}): NcCard => ({
  id, obra_id: "o1", obra_nome: "Obra Um", numero: `NC-${id}`, titulo: `Título ${id}`, descricao: null, prioridade: "media",
  etapa_nc: "aberta", prazo: null, posicao: 1, criado_em: "2026-12-20T12:00:00Z", criado_por: null, origem_href: null,
  origem_nc: "ficha_reprovada", referencia: null, disposicao: null, disposicao_justificativa: null, causa_raiz: null,
  acao_corretiva: null, evidencia_eficacia: null, motivo_cancelamento: null, migrada: false, responsaveis: [], ...over,
});

describe("prazoEmPalavras", () => {
  it.each([
    ["2026-12-26", "vencido", "Venceu ontem"],
    ["2026-12-24", "vencido", "Venceu há 3 dias"],
    ["2026-12-27", "perto", "Vence hoje"],
    ["2026-12-28", "perto", "Vence amanhã"],
    ["2026-12-29", "perto", "Vence em 2 dias"],
    ["2026-12-30", "folga", "Vence em 3 dias"],
    ["2027-01-03", "folga", "Vence em 7 dias"],
  ])("%s → %s, %s", (prazo, situacao, texto) => {
    expect(prazoEmPalavras(nc("a", { prazo }), HOJE)).toEqual({ situacao, texto });
  });

  it("sem prazo diz que não tem prazo", () => {
    expect(prazoEmPalavras(nc("a"), HOJE)).toEqual({ situacao: "sem_prazo", texto: "Sem prazo" });
  });

  it.each(["encerrada", "cancelada"] as const)("NC %s não tem prazo correndo, mesmo vencida", (etapa_nc) => {
    expect(prazoEmPalavras(nc("a", { etapa_nc, prazo: "2026-01-01" }), HOJE)).toBeNull();
  });
});

describe("diasEmAberto", () => {
  it("conta dias do calendário no fuso da obra, não blocos de 24 horas", () => {
    // 26/12 02:00 UTC ainda é 25/12 em Brasília.
    expect(diasEmAberto(nc("a", { criado_em: "2026-12-26T02:00:00Z" }), HOJE)).toBe(2);
    expect(diasEmAberto(nc("a", { criado_em: "2026-12-27T15:00:00Z" }), HOJE)).toBe(0);
  });
});

describe("indicadores do quadro", () => {
  const ncs = [
    nc("a", { prazo: "2026-12-20", prioridade: "alta", responsaveis: [{ user_id: "u1", nome: "Ana" }] }),
    nc("b", { prazo: "2027-01-20", prioridade: "urgente" }),
    nc("c", { etapa_nc: "acao_corretiva", responsaveis: [{ user_id: "u2", nome: "Bia" }] }),
    nc("d", { etapa_nc: "encerrada", prazo: "2026-01-01", prioridade: "urgente" }),
    nc("e", { etapa_nc: "cancelada" }),
  ];

  it("conta só as NCs em tratamento", () => {
    expect(contarIndicadores(ncs, { hoje: HOJE, userId: "u1" })).toEqual({
      tratamento: 4 - 1,
      vencidas: 1,
      sem_responsavel: 1,
      prioridade: 2,
      comigo: 1,
    });
  });

  it.each([
    ["tratamento", ["a", "b", "c"]],
    ["vencidas", ["a"]],
    ["sem_responsavel", ["b"]],
    ["prioridade", ["a", "b"]],
    ["comigo", ["a"]],
    [null, ["a", "b", "c", "d", "e"]],
  ] as const)("filtro %s mostra exatamente as que o indicador conta", (indicador, ids) => {
    expect(filtrarNcs(ncs, { indicador, texto: "", hoje: HOJE, userId: "u1" }).map((n) => n.id)).toEqual(ids);
  });
});

describe("busca do quadro", () => {
  const ncs = [
    nc("1", { numero: "NC-2026-001", titulo: "Espessura fora do critério", responsaveis: [{ user_id: "u", nome: "João Conceição" }] }),
    nc("2", { numero: "NC-2026-002", titulo: "Carga fria", referencia: "Lote L-77", obra_nome: "Ponte Nova" }),
  ];
  const achar = (texto: string) => filtrarNcs(ncs, { indicador: null, texto, hoje: HOJE, userId: null }).map((n) => n.id);

  it.each([
    ["criterio", ["1"]],
    ["conceicao", ["1"]],
    ["2026-002", ["2"]],
    ["l-77", ["2"]],
    ["ponte", ["2"]],
    ["ficha", ["1", "2"]],
    ["  ", ["1", "2"]],
    ["carga ponte", ["2"]],
    ["carga criterio", []],
  ])("“%s” acha %j", (texto, ids) => {
    expect(achar(texto)).toEqual(ids);
  });
});

describe("montarRaias", () => {
  const ncs = [
    nc("a", { responsaveis: [{ user_id: "u2", nome: "Zeca" }] }),
    nc("b"),
    nc("c", { responsaveis: [{ user_id: "u1", nome: "Ana" }, { user_id: "u2", nome: "Zeca" }] }),
  ];

  it("sem agrupamento é uma faixa só, sem título", () => {
    expect(montarRaias(ncs, "nenhum")).toEqual([{ chave: "", titulo: "", ncs }]);
  });

  it("por responsável: ordem alfabética, sem responsável primeiro, e NC de duas pessoas aparece uma vez só", () => {
    const r = montarRaias(ncs, "responsavel");
    expect(r.map((x) => [x.titulo, x.ncs.map((n) => n.id)])).toEqual([
      ["Sem responsável", ["b"]],
      ["Ana", ["c"]],
      ["Zeca", ["a"]],
    ]);
  });

  it("por prioridade: da mais alta para a mais baixa", () => {
    const r = montarRaias([nc("a", { prioridade: "baixa" }), nc("b", { prioridade: "urgente" })], "prioridade");
    expect(r.map((x) => x.titulo)).toEqual(["Urgente", "Baixa"]);
  });

  it("por obra: obras de mesmo nome não se misturam", () => {
    const r = montarRaias([nc("a", { obra_id: "o1" }), nc("b", { obra_id: "o2" })], "obra");
    expect(r).toHaveLength(2);
  });
});

describe("arraste", () => {
  it("a célula de uma raia leva de volta à etapa", () => {
    expect(destinoDoArraste(idCelula("disposicao", ""))).toBe("disposicao");
    expect(destinoDoArraste(idCelula("disposicao", "u1"))).toBe("disposicao");
    expect(destinoDoArraste("qualquer")).toBeNull();
  });

  it("cada etapa em tratamento diz o que falta para avançar", () => {
    for (const e of ETAPAS_NC) {
      const final = e === "encerrada" || e === "cancelada";
      expect(CRITERIO_AVANCO_NC[e] === null).toBe(final);
    }
  });

  it("agrupamento da URL só aceita os conhecidos", () => {
    expect(isAgrupamentoNc("obra")).toBe(true);
    expect(isAgrupamentoNc("etiqueta")).toBe(false);
  });
});

describe("iniciais", () => {
  it.each([
    ["Danillo Oliveira dos Santos", "DS"],
    ["Ana", "A"],
    ["  élcio   de Sá ", "ÉS"],
    ["", "?"],
  ])("%s → %s", (nome, esperado) => expect(iniciais(nome)).toBe(esperado));
});
