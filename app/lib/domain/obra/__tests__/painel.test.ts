import { describe, it, expect } from "vitest";
import type { ObraEscolha } from "../escolha";
import { contarPorTipo, resumoPorConcessao, totais } from "../painel";

const obra = (p: Partial<ObraEscolha> & { id: string }): ObraEscolha => ({
  nome: p.id, codigo: null, role: "admin", situacao: "ativo", projeto_id: "p1", projeto_nome: "Concessão Exemplo",
  ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: null, ...p,
});

const OBRAS = [
  obra({ id: "a", tipo_rotulo: "Retorno" }),
  obra({ id: "b", tipo_rotulo: "Retorno", situacao: "pausado" }),
  obra({ id: "c", tipo_rotulo: "Acessos", situacao: "encerrado" }),
  obra({ id: "d", tipo_rotulo: "Acessos", projeto_id: "p2", projeto_nome: "Anel BR-324" }),
  obra({ id: "e", tipo_rotulo: null, projeto_id: "p2", projeto_nome: "Anel BR-324" }),
];

describe("T-210 contarPorTipo", () => {
  it("conta por rótulo, sem tipo vira 'Sem tipo', ordena por contagem e depois nome", () => {
    expect(contarPorTipo(OBRAS)).toEqual([
      { tipo: "Acessos", n: 2 },
      { tipo: "Retorno", n: 2 },
      { tipo: "Sem tipo", n: 1 },
    ]);
  });
});

describe("T-210 resumoPorConcessao", () => {
  it("uma linha por concessão (ordem alfabética), concessão sem fichas fica com zeros", () => {
    const linhas = resumoPorConcessao(OBRAS, [{ projeto_id: "p1", total: 40, reprovadas: 3, abertas: 7 }]);
    expect(linhas).toEqual([
      { projeto_id: "p2", nome: "Anel BR-324", obras: 2, porSituacao: { ativo: 2, pausado: 0, encerrado: 0 },
        fichas: 0, naoConformidades: 0, pendencias: 0 },
      { projeto_id: "p1", nome: "Concessão Exemplo", obras: 3, porSituacao: { ativo: 1, pausado: 1, encerrado: 1 },
        fichas: 40, naoConformidades: 3, pendencias: 7 },
    ]);
  });

  it("totais somam todas as concessões; lista vazia dá zeros", () => {
    const t = totais(resumoPorConcessao(OBRAS, [{ projeto_id: "p1", total: 40, reprovadas: 3, abertas: 7 }]));
    expect(t).toEqual({ obras: 5, porSituacao: { ativo: 3, pausado: 1, encerrado: 1 }, fichas: 40, naoConformidades: 3, pendencias: 7 });
    expect(totais([])).toEqual({ obras: 0, porSituacao: { ativo: 0, pausado: 0, encerrado: 0 }, fichas: 0, naoConformidades: 0, pendencias: 0 });
  });
});
