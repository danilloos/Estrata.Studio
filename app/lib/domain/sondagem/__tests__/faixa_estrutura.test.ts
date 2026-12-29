import { describe, expect, it } from "vitest";
import { gruposNoIntervalo, recortarIntervalo, selecionarPontos, type PontoLeve } from "../faixa_estrutura";
import { montarEstruturas, type CamadaEstrutura, type PontoEstrutura } from "../janela_estrutura";
import { rotuloEstados, rotuloMaterial } from "../janela_pavimento";

const cam = (funcao: string, materialCod: string, espessuraCm: number): CamadaEstrutura => ({ funcao, materialCod, materialTexto: null, espessuraCm });

function pt(id: string, km: number, over: Partial<PontoEstrutura> = {}): PontoEstrutura {
  return {
    id, km, origem: "janela", projetoId: "p", rodovia: "BR-999/BA", via: "principal", faixa: "faixa_1", lado: "LD", tipoPista: "dupla",
    sentido: "crescente", conferida: true, recenciaEm: "2026-01-01T00:00:00Z", camadas: [cam("revestimento", "concreto_asfaltico", km)], ...over,
  };
}
const ids = (l: PontoLeve[]) => l.map((p) => p.id).sort();

describe("selecionarPontos", () => {
  it("leva os pontos do intervalo e a janela mais próxima de cada lado", () => {
    const l = [pt("a", 1), pt("b", 4), pt("c", 10), pt("d", 15), pt("e", 21), pt("f", 30)];
    expect(ids(selecionarPontos(l, 9, 20))).toEqual(["b", "c", "d", "e"]);
  });

  it("o testemunho de fora só vem quando está no km da janela vizinha", () => {
    const l = [pt("a", 4), pt("t1", 4, { origem: "testemunho" }), pt("t2", 6, { origem: "testemunho" }), pt("c", 10)];
    expect(ids(selecionarPontos(l, 9, 20))).toEqual(["a", "c", "t1"]);
  });

  it("procura os vizinhos em cada grupo e aceita mais de um vizinho", () => {
    const l = [pt("a", 1), pt("b", 4), pt("x", 2, { sentido: "decrescente" })];
    expect(ids(selecionarPontos(l, 9, 20))).toEqual(["b", "x"]);
    expect(ids(selecionarPontos(l, 9, 20, 2))).toEqual(["a", "b", "x"]);
  });
});

describe("recortarIntervalo", () => {
  const [g] = montarEstruturas([pt("a", 10), pt("b", 20)]);

  it("corta a transição na borda e interpola a espessura", () => {
    const r = recortarIntervalo(g.intervalos[0], 12, 15)!;
    expect(r).toMatchObject({ deKm: 12, ateKm: 15 });
    expect(r.camadas![0].de).toBeCloseTo(12);
    expect(r.camadas![0].ate).toBeCloseTo(15);
  });

  it("intervalo que só encosta na borda não aparece", () => {
    expect(recortarIntervalo(g.intervalos[0], 20, 25)).toBeNull();
    expect(recortarIntervalo(g.intervalos[0], 1, 10)).toBeNull();
  });
});

describe("gruposNoIntervalo", () => {
  it("transição que cruza o intervalo mantém o grupo, sem os pontos de fora; o resto sai", () => {
    const grupos = montarEstruturas([pt("a", 10), pt("b", 20), pt("x", 50, { sentido: "decrescente" })]);
    const r = gruposNoIntervalo(grupos, 12, 15);
    expect(r).toHaveLength(1);
    expect(r[0].direcao).toBe("crescente");
    expect(r[0].pontos).toEqual([]);
    expect(r[0].intervalos).toHaveLength(1);
  });

  it("aviso de km fora do intervalo não aparece", () => {
    const grupos = montarEstruturas([pt("a", 10), pt("a2", 10), pt("b", 20)]);
    expect(gruposNoIntervalo(grupos, 9, 12)[0].avisos).toHaveLength(1);
    expect(gruposNoIntervalo(grupos, 12, 20)[0].avisos).toHaveLength(0);
  });
});

describe("rótulos da camada", () => {
  it("material: o nome da lista, ou o texto quando é Outro ou antigo", () => {
    expect(rotuloMaterial("brita_graduada", "BGS")).toBe("Brita graduada");
    expect(rotuloMaterial("outro", "Escória")).toBe("Escória");
    expect(rotuloMaterial(null, "CBUQ")).toBe("CBUQ");
    expect(rotuloMaterial(null, "  ")).toBeNull();
  });

  it("estado visto a olho pede confirmação até existir ensaio ligado", () => {
    const c = { estados: ["desagregada", "outro"], outroTexto: "Mancha escura", visuais: ["desagregada"] };
    expect(rotuloEstados(c, false)).toEqual(["Desagregada (visual, a confirmar)", "Mancha escura"]);
    expect(rotuloEstados(c, true)).toEqual(["Desagregada (visual, com ensaio ligado: confira o resultado)", "Mancha escura"]);
  });
});
