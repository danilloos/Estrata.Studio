/**
 * T-49 — janela das colunas terminais do kanban de tarefas.
 *
 * O kanban trazia a tabela inteira nas 2 listagens (`listMinhasTarefas` e
 * `listTarefasObra`). Paginação posicional não serve: fatiaria no meio das
 * colunas e a página calcula o contador de ativas sobre o conjunto todo. O
 * corte é semântico — `aberta`/`em_andamento` são limitadas na prática pelo
 * tamanho do time e vêm SEMPRE; só `concluida`/`cancelada` ganham janela.
 *
 * O formato do filtro é a parte fácil de errar em silêncio: um `or`
 * malformado devolve 400 (barulhento), mas um `or` válido e semanticamente
 * errado passaria despercebido — daí os testes de composição abaixo.
 */

import { describe, it, expect } from "vitest";
import {
  KANBAN_COLUNAS,
  TAREFA_JANELA_TERMINAIS_DIAS,
  TAREFA_STATUS_TERMINAIS,
  cortesTerminaisIso,
  filtroJanelaKanban,
} from "../tarefa";

const HOJE = new Date("2026-09-14T12:00:00.000Z");

describe("TAREFA_STATUS_TERMINAIS", () => {
  it("são exatamente as colunas que acumulam para sempre", () => {
    expect([...TAREFA_STATUS_TERMINAIS]).toEqual(["concluida", "cancelada"]);
  });

  it("todas as 4 colunas do kanban estão classificadas", () => {
    const acionaveis = KANBAN_COLUNAS.filter(
      (s) => !TAREFA_STATUS_TERMINAIS.includes(s)
    );
    expect(acionaveis).toEqual(["aberta", "em_andamento"]);
    expect(acionaveis.length + TAREFA_STATUS_TERMINAIS.length).toBe(
      KANBAN_COLUNAS.length
    );
  });
});

describe("cortesTerminaisIso", () => {
  it("corta 90 dias atrás do momento dado", () => {
    expect(cortesTerminaisIso(HOJE)).toBe("2026-06-16T12:00:00.000Z");
  });

  it("usa a constante anunciada, não um número solto", () => {
    const corte = new Date(cortesTerminaisIso(HOJE));
    const dias = Math.round((HOJE.getTime() - corte.getTime()) / 86_400_000);
    expect(dias).toBe(TAREFA_JANELA_TERMINAIS_DIAS);
  });
});

describe("filtroJanelaKanban", () => {
  it("monta o `or` do PostgREST com acionáveis soltas e terminais na janela", () => {
    expect(filtroJanelaKanban(HOJE)).toBe(
      "status.in.(aberta,em_andamento),and(status.in.(concluida,cancelada),atualizado_em.gte.2026-06-16T12:00:00.000Z)"
    );
  });

  it("NÃO põe recorte de data sobre as acionáveis", () => {
    // A regressão que isto trava: uma tarefa aberta há 2 anos continua
    // acionável e some do board se alguém aplicar a janela nela também.
    // Verificado ao vivo contra o PostgREST local com 3 linhas reais.
    const filtro = filtroJanelaKanban(HOJE);
    const [parteAcionavel] = filtro.split(",and(");

    expect(parteAcionavel).toBe("status.in.(aberta,em_andamento)");
    expect(parteAcionavel).not.toContain("atualizado_em");
  });

  it("a janela incide só sobre os status terminais", () => {
    const filtro = filtroJanelaKanban(HOJE);
    const parteTerminal = filtro.slice(filtro.indexOf(",and(") + 1);

    expect(parteTerminal).toContain("concluida");
    expect(parteTerminal).toContain("cancelada");
    expect(parteTerminal).toContain("atualizado_em.gte.");
    expect(parteTerminal).not.toContain("aberta");
  });
});
