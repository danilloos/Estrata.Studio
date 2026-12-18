import { describe, it, expect } from "vitest";
import { cortarTerrenoPorObras, type ObraDeArte } from "../perfil_obras";

const pts = (...kms: number[]) => kms.map((km) => ({ km, cota: 100 + km }));
const obra = (kmInicial: number, kmFinal: number, nome = "Ponte do Rio Exemplo"): ObraDeArte => ({
  kmInicial,
  kmFinal,
  nome,
  tipo: "ponte",
});
const kms = (segs: { km: number }[][]) => segs.map((s) => s.map((p) => p.km));

describe("cortarTerrenoPorObras", () => {
  it("sem obras: uma linha só, sem barras", () => {
    const r = cortarTerrenoPorObras(pts(0, 1, 2, 3), []);
    expect(kms(r.segmentos)).toEqual([[0, 1, 2, 3]]);
    expect(r.barras).toEqual([]);
  });

  it("sem pontos: nenhum segmento", () => {
    expect(cortarTerrenoPorObras([], []).segmentos).toEqual([]);
  });

  it("obra no meio: tira os pontos de dentro e separa a linha em duas", () => {
    const r = cortarTerrenoPorObras(pts(0, 1, 2, 3, 4, 5), [obra(1.5, 3.5)]);
    expect(kms(r.segmentos)).toEqual([[0, 1], [4, 5]]);
    expect(r.barras).toEqual([{ kmInicial: 1.5, kmFinal: 3.5, nome: "Ponte do Rio Exemplo", tipo: "ponte" }]);
  });

  it("obra no começo do perfil: sobra só a linha depois dela", () => {
    const r = cortarTerrenoPorObras(pts(0, 1, 2, 3), [obra(-1, 1.5)]);
    expect(kms(r.segmentos)).toEqual([[2, 3]]);
  });

  it("obra no fim do perfil: sobra só a linha antes dela", () => {
    const r = cortarTerrenoPorObras(pts(0, 1, 2, 3), [obra(1.5, 9)]);
    expect(kms(r.segmentos)).toEqual([[0, 1]]);
  });

  it("duas obras seguidas: um trecho entre elas, sem ligar por cima do vão", () => {
    const r = cortarTerrenoPorObras(pts(0, 1, 2, 3, 4, 5, 6), [obra(0.5, 1.5, "A"), obra(3.5, 4.5, "B")]);
    expect(kms(r.segmentos)).toEqual([[0], [2, 3], [5, 6]]);
    expect(r.barras.map((b) => b.nome)).toEqual(["A", "B"]);
  });

  it("obras fora de ordem na entrada: barras saem em ordem de km", () => {
    const r = cortarTerrenoPorObras(pts(0, 1, 2, 3, 4, 5, 6), [obra(3.5, 4.5, "B"), obra(0.5, 1.5, "A")]);
    expect(r.barras.map((b) => b.nome)).toEqual(["A", "B"]);
  });

  it("obra sem nenhum ponto dentro: a linha não liga um lado ao outro", () => {
    const r = cortarTerrenoPorObras(pts(0, 1, 4, 5), [obra(2, 3)]);
    expect(kms(r.segmentos)).toEqual([[0, 1], [4, 5]]);
    expect(r.barras).toHaveLength(1);
  });

  it("pontos exatamente no limite saem da linha", () => {
    const r = cortarTerrenoPorObras(pts(0, 1, 2, 3, 4), [obra(1, 3)]);
    expect(kms(r.segmentos)).toEqual([[0], [4]]);
  });

  it("obra fora do alcance dos pontos não corta nada", () => {
    const r = cortarTerrenoPorObras(pts(0, 1, 2), [obra(5, 6)]);
    expect(kms(r.segmentos)).toEqual([[0, 1, 2]]);
  });

  it("não altera a lista de entrada nem a cota dos pontos", () => {
    const entrada = pts(0, 1, 2, 3);
    const copia = JSON.parse(JSON.stringify(entrada));
    const r = cortarTerrenoPorObras(entrada, [obra(0.5, 1.5)]);
    expect(entrada).toEqual(copia);
    expect(r.segmentos[0][0].cota).toBe(100);
  });
});
