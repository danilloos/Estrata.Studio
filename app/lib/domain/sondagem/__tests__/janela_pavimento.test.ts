import { describe, it, expect } from "vitest";
import {
  DEFEITOS_CODIGOS,
  DEFEITOS_SUPERFICIE,
  ESTADOS_CAMADA_CODIGOS,
  ESTADOS_VISUAIS,
  codigoCamadaTestemunho,
  erroDefeitos,
  erroEstadosCamada,
  espessuraTotalCm,
  estadosDaCamada,
  nomeDoDefeito,
  tipoDaCamada,
} from "../janela_pavimento";

const codigos = (funcao: string | null, mat: string | null, outro?: string | null) =>
  estadosDaCamada(funcao, mat, outro).map((e) => e.codigo).sort();

describe("defeitos de superfície", () => {
  it("21 códigos da norma + sem_defeito, sem repetição", () => {
    expect(DEFEITOS_SUPERFICIE).toHaveLength(21);
    expect(DEFEITOS_CODIGOS).toHaveLength(22);
    expect(new Set(DEFEITOS_CODIGOS).size).toBe(22);
    expect(nomeDoDefeito("JE")).toMatch(/jacaré/i);
    expect(nomeDoDefeito("XX")).toBeNull();
  });

  it.each([
    [[], null],
    [["FI", "TTC"], null],
    [["sem_defeito"], null],
    [["sem_defeito", "FI"], "não combina"],
    [["FI", "FI"], "repetido"],
    [["ZZ"], "desconhecido"],
  ] as const)("erroDefeitos(%j)", (lista, trecho) => {
    const e = erroDefeitos(lista);
    if (trecho === null) expect(e).toBeNull();
    else expect(e).toContain(trecho);
  });
});

describe("tipo da camada", () => {
  it.each([
    ["concreto_asfaltico", undefined, "asfaltica"],
    ["tratamento_superficial", undefined, "asfaltica"],
    ["brita_graduada", undefined, "granular"],
    ["macadame", undefined, "granular"],
    ["solo_cimento", undefined, "cimentada"],
    ["solo_estabilizado", undefined, "solo"],
    ["paralelepipedo", undefined, null],
    ["outro", "granular", "granular"],
    ["outro", undefined, null],
    [null, undefined, null],
  ] as const)("%s + %s = %s", (mat, outro, esperado) => {
    expect(tipoDaCamada(mat, outro)).toBe(esperado);
  });
});

describe("estados oferecidos por camada", () => {
  const comuns = ["deformada", "sem_alteracao_visivel", "umida_ou_saturada"];
  it("asfáltica = comuns + 3 próprios", () => {
    expect(codigos("revestimento", "concreto_asfaltico")).toEqual(
      [...comuns, "trincada_toda_espessura", "desagregada", "descolada_camada_inferior"].sort(),
    );
  });
  it("granular = comuns + 3 próprios", () => {
    expect(codigos("base", "brita_graduada")).toEqual(
      [...comuns, "contaminada_por_finos", "com_bombeamento", "mal_compactada"].sort(),
    );
  });
  it("cimentada = comuns + retração", () => {
    expect(codigos("base", "solo_cimento")).toEqual([...comuns, "trincada_por_retracao"].sort());
  });
  it("subleito = comuns + expansiva + bombeamento", () => {
    expect(codigos("subleito", "solo_estabilizado")).toEqual([...comuns, "expansiva", "com_bombeamento"].sort());
    expect(codigos("subleito", null)).toEqual([...comuns, "expansiva", "com_bombeamento"].sort());
  });
  it("paralelepípedo e concreto de cimento: só comuns", () => {
    expect(codigos("revestimento", "paralelepipedo")).toEqual(comuns);
    expect(codigos("revestimento", "concreto_cimento")).toEqual(comuns);
  });
  it("Outro segue o tipo escolhido", () => {
    expect(codigos("base", "outro", "cimentada")).toContain("trincada_por_retracao");
    expect(codigos("base", "outro", "asfaltica")).toContain("desagregada");
    expect(codigos("base", "outro", null)).toEqual(comuns);
  });
});

describe("erroEstadosCamada", () => {
  const base = { funcao: "base", materialCod: "brita_graduada" };
  it.each([
    ["válido", { ...base, estados: ["umida_ou_saturada", "mal_compactada"], estadosVisuais: ["mal_compactada"] }, null],
    ["vazio", { ...base, estados: [] }, null],
    ["sem alteração sozinho", { ...base, estados: ["sem_alteracao_visivel"] }, null],
    ["sem alteração com outro", { ...base, estados: ["sem_alteracao_visivel", "deformada"] }, "não combina"],
    ["repetido", { ...base, estados: ["deformada", "deformada"] }, "repetido"],
    ["estado de outro tipo", { ...base, estados: ["desagregada"] }, "não vale"],
    ["outro sem texto", { ...base, estados: ["outro"] }, "pede o texto"],
    ["outro com texto", { ...base, estados: ["outro"], estadoOutroTexto: "mancha de óleo" }, null],
    ["texto sem outro", { ...base, estados: ["deformada"], estadoOutroTexto: "x" }, "sem o estado"],
    ["visual fora da lista", { ...base, estados: ["deformada"], estadosVisuais: ["deformada"] }, "a olho"],
    ["visual sem estado", { ...base, estados: ["deformada"], estadosVisuais: ["mal_compactada"] }, "sem o estado"],
  ] as const)("%s", (_n, entrada, trecho) => {
    const e = erroEstadosCamada(entrada as never);
    if (trecho === null) expect(e).toBeNull();
    else expect(e).toContain(trecho);
  });

  it("listas de estados", () => {
    expect(ESTADOS_CAMADA_CODIGOS).toHaveLength(12);
    expect([...ESTADOS_VISUAIS].sort()).toEqual(["contaminada_por_finos", "desagregada", "mal_compactada"]);
  });
});

describe("espessura total", () => {
  it("soma revestimento, base, sub-base e reforço; subleito fora", () => {
    expect(
      espessuraTotalCm([
        { funcao: "revestimento", espessuraCm: 5 },
        { funcao: "base", espessuraCm: 15.5 },
        { funcao: "sub_base", espessuraCm: 20 },
        { funcao: "reforco", espessuraCm: 10 },
        { funcao: "subleito", espessuraCm: 100 },
      ]),
    ).toBe(50.5);
  });
  it("ignora camada sem espessura ou sem função", () => {
    expect(espessuraTotalCm([{ funcao: null, espessuraCm: 5 }, { funcao: "base", espessuraCm: null }])).toBe(0);
  });
});

describe("código da camada do testemunho", () => {
  it("junta código e sufixo", () => {
    expect(codigoCamadaTestemunho("CPA-0001", "A")).toBe("CPA-0001-A");
    expect(codigoCamadaTestemunho("CPA-0001", null)).toBe("CPA-0001");
    expect(codigoCamadaTestemunho("CP-0001", "A")).toBe("CP-0001-A");
  });
});
