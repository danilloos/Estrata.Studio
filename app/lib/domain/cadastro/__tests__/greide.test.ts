import { describe, it, expect } from "vitest";
import {
  DIST_MAX_PERFIL_KM,
  arredondar,
  cotaNoGreide,
  cotaNoPerfil,
  curvaDoPiv,
  greideDaCelula,
  perfilDeMarcos,
  valorK,
  type Piv,
} from "../greide";
import { CASOS_CELULA, CASOS_PIV, MARCOS, PERFIL_DE_MARCOS } from "./greide_casos";

const T1 = "T1";

describe("arredondar", () => {
  it("meio ponto vai para longe do zero, como o round do banco", () => {
    expect(arredondar(0.0625, 3)).toBe(0.063);
    expect(arredondar(-0.0625, 3)).toBe(-0.063);
    expect(arredondar(2.5, 0)).toBe(3);
    expect(arredondar(-2.5, 0)).toBe(-3);
  });
});

describe("valorK", () => {
  it("K = comprimento / diferença de rampas, sempre positivo", () => {
    expect(valorK(200, 2, -3)).toBe(40);
    expect(valorK(300, -4, 1)).toBe(60);
    expect(valorK(200, -3, 2)).toBe(40);
  });

  it("sem curva ou sem diferença de rampas não há K", () => {
    expect(valorK(0, 2, -3)).toBeNull();
    expect(valorK(100, 1, 1)).toBeNull();
    expect(valorK(100, null, 1)).toBeNull();
    expect(valorK(100, 1, null)).toBeNull();
  });
});

describe("curvaDoPiv", () => {
  it.each(CASOS_PIV)("$nome", ({ piv, esperado }) => {
    expect(curvaDoPiv(piv)).toEqual(esperado);
  });
});

describe("cotaNoGreide", () => {
  const pivs: Piv[] = [
    { trecho: T1, kmPiv: 1, cotaPiv: 100, rampaEntradaPct: null, rampaSaidaPct: 2, compCurvaM: 0 },
    { trecho: T1, kmPiv: 2, cotaPiv: 120, rampaEntradaPct: 2, rampaSaidaPct: -3, compCurvaM: 200 },
    { trecho: T1, kmPiv: 3, cotaPiv: 90, rampaEntradaPct: -3, rampaSaidaPct: null, compCurvaM: 0 },
  ];

  it("na tangente, segue a rampa de saída do PIV anterior", () => {
    expect(cotaNoGreide(pivs, T1, 1)).toBe(100);
    expect(cotaNoGreide(pivs, T1, 1.5)).toBe(110);
    expect(cotaNoGreide(pivs, T1, 2.5)).toBe(105);
    expect(cotaNoGreide(pivs, T1, 3)).toBe(90);
  });

  it("na curva parabólica, passa abaixo do PIV convexo por A·L/800 (1,25 m) e toca as tangentes nas pontas", () => {
    expect(cotaNoGreide(pivs, T1, 2)).toBe(118.75);
    expect(cotaNoGreide(pivs, T1, 1.9)).toBe(118);
    expect(cotaNoGreide(pivs, T1, 2.1)).toBe(117);
  });

  it("curva côncava passa acima do PIV", () => {
    const concava: Piv[] = [
      { trecho: T1, kmPiv: 0, cotaPiv: 10, rampaEntradaPct: null, rampaSaidaPct: -4, compCurvaM: 0 },
      { trecho: T1, kmPiv: 1, cotaPiv: -30, rampaEntradaPct: -4, rampaSaidaPct: 1, compCurvaM: 400 },
    ];
    // A = 5%, L = 400 m: E = 5 × 400 / 800 = 2,5 m acima do PIV
    expect(cotaNoGreide(concava, T1, 1)).toBe(-27.5);
  });

  it("não depende da ordem e não extrapola fora do primeiro e do último PIV", () => {
    expect(cotaNoGreide([...pivs].reverse(), T1, 1.5)).toBe(110);
    expect(cotaNoGreide(pivs, T1, 0.5)).toBeNull();
    expect(cotaNoGreide(pivs, T1, 3.5)).toBeNull();
    expect(cotaNoGreide([], T1, 1)).toBeNull();
  });

  it("sem rampa de saída não há como seguir a tangente", () => {
    const sem: Piv[] = [
      { trecho: T1, kmPiv: 1, cotaPiv: 100, rampaEntradaPct: null, rampaSaidaPct: null, compCurvaM: 0 },
      { trecho: T1, kmPiv: 2, cotaPiv: 120, rampaEntradaPct: 2, rampaSaidaPct: null, compCurvaM: 0 },
    ];
    expect(cotaNoGreide(sem, T1, 1.5)).toBeNull();
  });

  it("só vale o PIV do mesmo trecho SNV: o km SNV de outro trecho não entra", () => {
    const outro: Piv[] = [...pivs, { trecho: "T2", kmPiv: 1.2, cotaPiv: 500, rampaEntradaPct: null, rampaSaidaPct: 0, compCurvaM: 0 }];
    expect(cotaNoGreide(outro, T1, 1.5)).toBe(110);
    expect(cotaNoGreide(outro, "T2", 1.2)).toBe(500);
    expect(cotaNoGreide(outro, "T2", 1.5)).toBeNull();
    expect(cotaNoGreide(outro, "T3", 1.5)).toBeNull();
  });
});

describe("perfilDeMarcos", () => {
  it("a cota do marco é a da topografia de projeto quando existe; marco sem cota e marco sem km SNV ficam fora", () => {
    expect(perfilDeMarcos(MARCOS)).toEqual(PERFIL_DE_MARCOS);
  });

  it("devolve por trecho e na ordem do km, qualquer que seja a ordem de entrada", () => {
    expect(perfilDeMarcos([...MARCOS].reverse())).toEqual(PERFIL_DE_MARCOS);
  });

  it("o mesmo km SNV em dois trechos dá dois pontos, sem colisão", () => {
    const mesmoKm = PERFIL_DE_MARCOS.filter((p) => p.km === 10);
    expect(mesmoKm.map((p) => p.trecho)).toEqual(["T1", "T2"]);
  });

  it("as cotas dos marcos viram a cota do perfil nos próprios marcos", () => {
    for (const p of PERFIL_DE_MARCOS) expect(cotaNoPerfil(PERFIL_DE_MARCOS, p.trecho, p.km)).toBe(p.cotaM);
  });
});

describe("cotaNoPerfil", () => {
  it("interpola em linha reta entre dois pontos vizinhos do mesmo trecho", () => {
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, T1, 10.1)).toBe(101);
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, T1, 10.3)).toBe(101.5);
  });

  it("fora do alcance do perfil, ou de trecho sem perfil, não devolve valor", () => {
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, T1, 9.9)).toBeNull();
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, T1, 10.7)).toBeNull();
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, "T9", 10.1)).toBeNull();
    expect(cotaNoPerfil([], T1, 10)).toBeNull();
  });

  it(`não interpola entre pontos a mais de ${DIST_MAX_PERFIL_KM * 1000} m; no próprio ponto a cota existe`, () => {
    expect(DIST_MAX_PERFIL_KM).toBe(0.2);
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, "T2", 10.2)).toBeNull();
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, "T2", 10.4)).toBe(204);
  });

  it("200 m exatos ainda interpolam (o ponto flutuante de 10,6 − 10,4 não derruba)", () => {
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, T1, 10.5)).toBe(101);
  });
});

describe("greideDaCelula", () => {
  const pivs: Piv[] = [CASOS_PIV[4].piv];

  it.each(CASOS_CELULA)("$nome", ({ trecho, kmIni, kmFim, compRealM, esperado }) => {
    expect(greideDaCelula(PERFIL_DE_MARCOS, pivs, trecho, kmIni, kmFim, compRealM)).toEqual(esperado);
  });

  it("a ordem dos pontos do perfil não muda o resultado", () => {
    const c = CASOS_CELULA[2];
    expect(greideDaCelula([...PERFIL_DE_MARCOS].reverse(), pivs, c.trecho, c.kmIni, c.kmFim)).toEqual(c.esperado);
  });

  it("célula sem comprimento não tem rampa", () => {
    expect(greideDaCelula(PERFIL_DE_MARCOS, pivs, T1, 10.1, 10.1).rampaMediaPct).toBeNull();
  });

  it("a curva de PIV de outro trecho não conta", () => {
    expect(greideDaCelula(PERFIL_DE_MARCOS, pivs, "T2", 10.0, 10.4).curva).toBe("nao");
  });
});
