import { describe, it, expect } from "vitest";
import {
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
    { kmPiv: 1, cotaPiv: 100, rampaEntradaPct: null, rampaSaidaPct: 2, compCurvaM: 0 },
    { kmPiv: 2, cotaPiv: 120, rampaEntradaPct: 2, rampaSaidaPct: -3, compCurvaM: 200 },
    { kmPiv: 3, cotaPiv: 90, rampaEntradaPct: -3, rampaSaidaPct: null, compCurvaM: 0 },
  ];

  it("na tangente, segue a rampa de saída do PIV anterior", () => {
    expect(cotaNoGreide(pivs, 1)).toBe(100);
    expect(cotaNoGreide(pivs, 1.5)).toBe(110);
    expect(cotaNoGreide(pivs, 2.5)).toBe(105);
    expect(cotaNoGreide(pivs, 3)).toBe(90);
  });

  it("na curva parabólica, passa abaixo do PIV convexo por A·L/800 (1,25 m) e toca as tangentes nas pontas", () => {
    expect(cotaNoGreide(pivs, 2)).toBe(118.75);
    expect(cotaNoGreide(pivs, 1.9)).toBe(118);
    expect(cotaNoGreide(pivs, 2.1)).toBe(117);
  });

  it("curva côncava passa acima do PIV", () => {
    const concava: Piv[] = [
      { kmPiv: 0, cotaPiv: 10, rampaEntradaPct: null, rampaSaidaPct: -4, compCurvaM: 0 },
      { kmPiv: 1, cotaPiv: -30, rampaEntradaPct: -4, rampaSaidaPct: 1, compCurvaM: 400 },
    ];
    // A = 5%, L = 400 m: E = 5 × 400 / 800 = 2,5 m acima do PIV
    expect(cotaNoGreide(concava, 1)).toBe(-27.5);
  });

  it("não depende da ordem e não extrapola fora do primeiro e do último PIV", () => {
    expect(cotaNoGreide([...pivs].reverse(), 1.5)).toBe(110);
    expect(cotaNoGreide(pivs, 0.5)).toBeNull();
    expect(cotaNoGreide(pivs, 3.5)).toBeNull();
    expect(cotaNoGreide([], 1)).toBeNull();
  });

  it("sem rampa de saída não há como seguir a tangente", () => {
    const sem: Piv[] = [
      { kmPiv: 1, cotaPiv: 100, rampaEntradaPct: null, rampaSaidaPct: null, compCurvaM: 0 },
      { kmPiv: 2, cotaPiv: 120, rampaEntradaPct: 2, rampaSaidaPct: null, compCurvaM: 0 },
    ];
    expect(cotaNoGreide(sem, 1.5)).toBeNull();
  });
});

describe("perfilDeMarcos", () => {
  it("a cota do marco é a da topografia de projeto quando existe; marco sem cota fica fora", () => {
    expect(perfilDeMarcos(MARCOS)).toEqual(PERFIL_DE_MARCOS);
  });

  it("devolve na ordem do km", () => {
    expect(perfilDeMarcos([...MARCOS].reverse())).toEqual(PERFIL_DE_MARCOS);
  });

  it("as cotas dos marcos viram a cota do perfil nos próprios marcos", () => {
    const perfil = perfilDeMarcos(MARCOS);
    for (const p of perfil) expect(cotaNoPerfil(perfil, p.km)).toBe(p.cotaM);
  });
});

describe("cotaNoPerfil", () => {
  it("interpola em linha reta entre dois pontos vizinhos", () => {
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, 1.1)).toBe(101);
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, 1.3)).toBe(101.5);
  });

  it("fora do alcance do perfil não devolve valor", () => {
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, 0.9)).toBeNull();
    expect(cotaNoPerfil(PERFIL_DE_MARCOS, 1.7)).toBeNull();
    expect(cotaNoPerfil([], 1)).toBeNull();
  });
});

describe("greideDaCelula", () => {
  const pivs: Piv[] = [CASOS_PIV[4].piv];

  it.each(CASOS_CELULA)("$nome", ({ kmIni, kmFim, compRealM, esperado }) => {
    expect(greideDaCelula(PERFIL_DE_MARCOS, pivs, kmIni, kmFim, compRealM)).toEqual(esperado);
  });

  it("a ordem dos pontos do perfil não muda o resultado", () => {
    const c = CASOS_CELULA[2];
    expect(greideDaCelula([...PERFIL_DE_MARCOS].reverse(), pivs, c.kmIni, c.kmFim)).toEqual(c.esperado);
  });

  it("célula sem comprimento não tem rampa", () => {
    expect(greideDaCelula(PERFIL_DE_MARCOS, pivs, 1.1, 1.1).rampaMediaPct).toBeNull();
  });
});
