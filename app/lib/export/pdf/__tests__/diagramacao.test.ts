import { describe, expect, it } from "vitest";
import { blocosDaTabela, linhasDeCampos, linhasInteiras, pesosDasColunas } from "../diagramacao";
import { partirPalavra } from "../fontes";

const c = (rotulo: string, valor: string) => ({ chave: rotulo, rotulo, valor });

describe("campos na linha", () => {
  it("dois curtos dividem a linha, o longo ocupa a folha e puxa o curto que ficou sozinho ao lado dele; a ordem não muda", () => {
    const longo = c("Observação", "Texto livre bem comprido que não cabe em meia folha do laudo");
    const linhas = linhasDeCampos([c("A", "1"), c("B", "2"), c("C", "3"), longo, c("D", "4")]);
    expect(linhas.map((l) => l.map((x) => x.rotulo))).toEqual([["A", "B"], ["C"], ["Observação"], ["D"]]);
    expect(linhasInteiras(linhas)).toEqual([false, true, true, true]);
    expect(linhasInteiras(linhasDeCampos([c("A", "1"), c("B", "2"), c("C", "3")]))).toEqual([false, false]);
  });

  it("rótulo longo com valor de número ainda cabe em meia folha", () => {
    expect(linhasDeCampos([c("Grau de saturação do CP 1 condicionado (%)", "78,5"), c("B", "2")])).toHaveLength(1);
  });
});

describe("largura das colunas", () => {
  it("a coluna não fica menor que a maior palavra e o texto longo ganha mais espaço, com teto", () => {
    const [curta, titulo, texto] = pesosDasColunas(["Nº", "Temperatura (°C)", "Local"], [["1", "150,5", "Um texto de descrição muito, muito comprido"]]);
    expect(curta).toBe(4);
    expect(titulo).toBe(13);
    expect(texto).toBe(26);
  });
});

describe("tabela de poucas colunas", () => {
  const linhas = Array.from({ length: 25 }, (_, i) => i);
  it("com muitas linhas segue no bloco ao lado, sem perder nem trocar a ordem", () => {
    const { blocos, faixas } = blocosDaTabela(3, linhas);
    expect(blocos).toBe(3);
    expect(faixas).toHaveLength(9);
    expect(faixas.flat()).toEqual(linhas);
  });
  it("curta ocupa só um bloco; com muitas colunas usa a folha toda", () => {
    expect(blocosDaTabela(3, linhas.slice(0, 5))).toEqual({ blocos: 3, faixas: [[0], [1], [2], [3], [4]] });
    expect(blocosDaTabela(14, linhas).blocos).toBe(1);
  });
});

describe("palavra no fim da linha", () => {
  it("palavra do português não é partida; código comprido sem espaço é", () => {
    expect(partirPalavra("desproporcionalmente")).toEqual(["desproporcionalmente"]);
    const codigo = "X".repeat(40);
    expect(partirPalavra(codigo).join("")).toBe(codigo);
    expect(partirPalavra(codigo).length).toBeGreaterThan(1);
  });
});
