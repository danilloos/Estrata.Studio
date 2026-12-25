import { describe, it, expect } from "vitest";
import { faixasCorteAterro, type PontoTerrenoIntervalo } from "../perfil_intervalo";
import { RAIO_PERFIL_M, SUPERFICIE_TRECHO, mesclarTerrenoComSuperficie, type AmostraSuperficie } from "../perfil_superficie";

const antigo = (km: number, cota: number): PontoTerrenoIntervalo => ({ km, cota, trecho: "999AAA0010", kmSnv: km - 10 });
const SUP = { nome: "Terreno de teste", dtLevantamento: "2026-01-10" };
const am = (km: number, cota: number | null): AmostraSuperficie => ({ km, cota });

describe("mesclarTerrenoComSuperficie", () => {
  it("o raio de leitura é de 5 m (o texto da legenda e o banco usam o mesmo número)", () => {
    expect(RAIO_PERFIL_M).toBe(5);
  });

  it("sem superfície (amostras ausentes): fica o terreno antigo, sem marca de origem", () => {
    const t = [antigo(20, 100), antigo(20.1, 101)];
    expect(mesclarTerrenoComSuperficie({ terreno: t, amostras: null, superficie: SUP })).toEqual({ terreno: t });
  });

  it("superfície sem nenhuma amostra com cota no intervalo: fica o terreno antigo", () => {
    const t = [antigo(20, 100)];
    const r = mesclarTerrenoComSuperficie({ terreno: t, amostras: [am(20, null), am(20.02, null)], superficie: SUP });
    expect(r).toEqual({ terreno: t });
  });

  it("com amostras: o terreno vem só da superfície (o antigo some), na ordem do km, e a origem leva nome e data", () => {
    const r = mesclarTerrenoComSuperficie({
      terreno: [antigo(20, 50), antigo(20.04, 51)],
      amostras: [am(20, 100), am(20.02, 101), am(20.04, 102)],
      superficie: SUP,
    });
    expect(r.terreno.map((p) => [p.km, p.cota])).toEqual([[20, 100], [20.02, 101], [20.04, 102]]);
    expect(r.terreno.every((p) => p.trecho === SUPERFICIE_TRECHO)).toBe(true);
    expect(r.terrenoSuperficie).toEqual({ nome: "Terreno de teste", dtLevantamento: "2026-01-10", temLacuna: false });
  });

  it("amostra sem medida (cota nula) NÃO vira ponto, não é preenchida com o terreno antigo e quebra a linha no ponto seguinte", () => {
    const r = mesclarTerrenoComSuperficie({
      terreno: [antigo(20.02, 999), antigo(20.04, 999)],
      amostras: [am(20, 100), am(20.02, null), am(20.04, null), am(20.06, 103), am(20.08, 104)],
      superficie: SUP,
    });
    expect(r.terreno.map((p) => p.km)).toEqual([20, 20.06, 20.08]);
    expect(r.terreno.map((p) => p.quebraAntes === true)).toEqual([false, true, false]);
    expect(r.terrenoSuperficie?.temLacuna).toBe(true);
  });

  it("lacuna nas pontas do intervalo: acusa a lacuna mas não marca quebra (não há ponto do outro lado)", () => {
    const r = mesclarTerrenoComSuperficie({
      terreno: [],
      amostras: [am(20, null), am(20.02, 101), am(20.04, 102), am(20.06, null)],
      superficie: SUP,
    });
    expect(r.terreno.map((p) => p.quebraAntes === true)).toEqual([false, false]);
    expect(r.terrenoSuperficie?.temLacuna).toBe(true);
  });

  it("a ordem das amostras não importa: sai ordenada por km, e a quebra segue a vizinhança por km", () => {
    const r = mesclarTerrenoComSuperficie({
      terreno: [],
      amostras: [am(20.06, 103), am(20, 100), am(20.04, null), am(20.02, 101)],
      superficie: SUP,
    });
    expect(r.terreno.map((p) => p.km)).toEqual([20, 20.02, 20.06]);
    expect(r.terreno.map((p) => p.quebraAntes === true)).toEqual([false, false, true]);
  });

  it("data de levantamento ausente fica nula na origem", () => {
    const r = mesclarTerrenoComSuperficie({ terreno: [], amostras: [am(20, 100)], superficie: { nome: "X", dtLevantamento: null } });
    expect(r.terrenoSuperficie?.dtLevantamento).toBeNull();
  });

  it("guarda o km SNV igual ao km do marco (a superfície só conhece o km da concessão)", () => {
    const r = mesclarTerrenoComSuperficie({ terreno: [], amostras: [am(20.5, 100)], superficie: SUP });
    expect(r.terreno[0]).toMatchObject({ km: 20.5, kmSnv: 20.5, cota: 100 });
  });
});

describe("faixasCorteAterro com quebra do terreno", () => {
  const projeto = [
    { km: 20, cota: 100 },
    { km: 20.2, cota: 100 },
  ];
  it("não liga os dois lados de uma lacuna (quebraAntes fecha a faixa), mesmo a menos de 200 m", () => {
    const ligado = faixasCorteAterro(
      [{ km: 20, cota: 101 }, { km: 20.02, cota: 101 }, { km: 20.06, cota: 101 }, { km: 20.08, cota: 101 }],
      projeto
    );
    expect(ligado).toHaveLength(1);
    expect(ligado[0].pontos).toHaveLength(4);
    const quebrado = faixasCorteAterro(
      [{ km: 20, cota: 101 }, { km: 20.02, cota: 101 }, { km: 20.06, cota: 101, quebraAntes: true }, { km: 20.08, cota: 101 }],
      projeto
    );
    expect(quebrado).toHaveLength(2);
    expect(quebrado.map((f) => f.pontos.length)).toEqual([2, 2]);
  });
});
