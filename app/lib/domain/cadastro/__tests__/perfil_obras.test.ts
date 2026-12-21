import { describe, it, expect } from "vitest";
import { cortarTerrenoPorObras, obraNoKm, tipoDeObraNoKm, type ObraDeArte } from "../perfil_obras";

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

describe("cortarTerrenoPorObras: folga de 10 m e tipo da obra", () => {
  const comTipo = (tipo: string, kmInicial = 2, kmFinal = 3): ObraDeArte => ({ kmInicial, kmFinal, nome: "Obra de Teste", tipo });
  // pontos de 5 em 5 m: 1,99 e 3,01 ficam a 10 m das pontas, 1,985 e 3,015 além da folga
  const fino = pts(1.97, 1.985, 1.99, 2, 2.5, 3, 3.01, 3.015, 3.03);

  it("ponte: some o ponto até 10 m antes e depois das pontas; a barra mostra o comprimento real", () => {
    const r = cortarTerrenoPorObras(fino, [comTipo("ponte")]);
    expect(kms(r.segmentos)).toEqual([[1.97, 1.985], [3.015, 3.03]]);
    expect(r.barras).toEqual([{ kmInicial: 2, kmFinal: 3, nome: "Obra de Teste", tipo: "ponte" }]);
  });

  it("viaduto: corta como a ponte", () => {
    const r = cortarTerrenoPorObras(fino, [comTipo("viaduto")]);
    expect(kms(r.segmentos)).toEqual([[1.97, 1.985], [3.015, 3.03]]);
  });

  it("passarela: aparece como barra e a linha do terreno passa por baixo, sem corte", () => {
    const r = cortarTerrenoPorObras(fino, [comTipo("passarela")]);
    expect(kms(r.segmentos)).toEqual([[1.97, 1.985, 1.99, 2, 2.5, 3, 3.01, 3.015, 3.03]]);
    expect(r.barras).toHaveLength(1);
  });

  it("tipo desconhecido não corta o terreno", () => {
    expect(kms(cortarTerrenoPorObras(fino, [comTipo("tunel")]).segmentos)).toHaveLength(1);
  });

  it("a folga é o terceiro parâmetro: zero devolve o corte antigo", () => {
    const r = cortarTerrenoPorObras(fino, [comTipo("ponte")], 0);
    expect(kms(r.segmentos)).toEqual([[1.97, 1.985, 1.99], [3.01, 3.015, 3.03]]);
  });

  it("ponte e passarela juntas: só a ponte corta, as duas viram barra", () => {
    const r = cortarTerrenoPorObras(fino, [comTipo("passarela", 2.4, 2.6), comTipo("ponte", 2, 3)]);
    expect(kms(r.segmentos)).toEqual([[1.97, 1.985], [3.015, 3.03]]);
    expect(r.barras.map((b) => b.tipo)).toEqual(["ponte", "passarela"]);
  });

  it("obra entre dois pontos vizinhos: a folga também fecha a linha", () => {
    const r = cortarTerrenoPorObras(pts(1.9, 3.1), [comTipo("ponte")]);
    expect(kms(r.segmentos)).toEqual([[1.9], [3.1]]);
  });
});

describe("tipoDeObraNoKm", () => {
  const com = (tipo: string, ini = 2, fim = 3): ObraDeArte => ({ kmInicial: ini, kmFinal: fim, nome: "X", tipo });

  it("sem obra: nada", () => {
    expect(tipoDeObraNoKm(2.5, [])).toBeNull();
  });

  it("dentro de ponte ou viaduto: o tipo; fora: nada", () => {
    expect(tipoDeObraNoKm(2.5, [com("ponte")])).toBe("ponte");
    expect(tipoDeObraNoKm(2.5, [com("viaduto")])).toBe("viaduto");
    expect(tipoDeObraNoKm(1.5, [com("ponte")])).toBeNull();
  });

  it("passarela não marca", () => {
    expect(tipoDeObraNoKm(2.5, [com("passarela")])).toBeNull();
  });

  it("mesma folga de 10 m e limites incluídos, como no corte da linha", () => {
    expect(tipoDeObraNoKm(1.99, [com("ponte")])).toBe("ponte");
    expect(tipoDeObraNoKm(3.01, [com("ponte")])).toBe("ponte");
    expect(tipoDeObraNoKm(1.989, [com("ponte")])).toBeNull();
    expect(tipoDeObraNoKm(3.011, [com("ponte")])).toBeNull();
  });

  it("concorda com o corte: ponto cortado da linha é ponto marcado", () => {
    const todos = Array.from({ length: 601 }, (_, i) => ({ km: i / 100, cota: 100 }));
    const obras = [com("ponte", 2, 3), com("viaduto", 4.2, 4.4), com("passarela", 5, 5.2)];
    const mantidos = new Set(cortarTerrenoPorObras(todos, obras).segmentos.flat().map((p) => p.km));
    for (const p of todos) {
      expect(tipoDeObraNoKm(p.km, obras) !== null).toBe(!mantidos.has(p.km));
    }
  });
});

describe("obraNoKm", () => {
  const com = (tipo: string, nome: string, ini = 2, fim = 3): ObraDeArte => ({ kmInicial: ini, kmFinal: fim, nome, tipo });

  it("devolve a obra inteira (com o nome) que cobre o km, com a mesma folga do corte", () => {
    const ponte = com("ponte", "Ponte do Rio Claro");
    expect(obraNoKm(2.5, [ponte])).toBe(ponte);
    expect(obraNoKm(1.99, [ponte])).toBe(ponte);
    expect(obraNoKm(1.989, [ponte])).toBeNull();
  });

  it("passarela e lista vazia: nada", () => {
    expect(obraNoKm(2.5, [com("passarela", "Passarela Teste")])).toBeNull();
    expect(obraNoKm(2.5, [])).toBeNull();
  });
});
