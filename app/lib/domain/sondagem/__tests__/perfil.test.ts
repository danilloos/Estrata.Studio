import { describe, it, expect } from "vitest";
import { montarPerfil, type FuroPerfil, type CamadaPerfil } from "../perfil";

const cam = (id: string, unidadeId: string | null, ordem: number | null, profDe: number, profAte: number, lente = false): CamadaPerfil =>
  ({ id, unidadeId, ordem, profDe, profAte, lente });
const furo = (id: string, km: number, camadas: CamadaPerfil[], extra: Partial<FuroPerfil> = {}): FuroPerfil => ({
  id, codigo: id, km, cotaBoca: 100, cotaEstimada: false,
  profFinal: Math.max(...camadas.map((c) => c.profAte)), camadas, naProf: null, ...extra,
});

const todosFinitos = (p: ReturnType<typeof montarPerfil>) =>
  [...p.poligonos.flatMap((q) => q.pontos), ...p.na.flat()].every(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
const arred = (pts: readonly (readonly [number, number])[]) => pts.map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)]);

describe("montarPerfil — §Sondagens §6", () => {
  it("regra 1: unidade nos dois furos liga topo e base linearmente", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2)]),
      furo("B", 10.2, [cam("b1", "aterro", 1, 0, 4)], { cotaBoca: 104 }),
    ]);
    expect(p.poligonos).toHaveLength(1);
    expect(p.poligonos[0]).toMatchObject({ unidadeId: "aterro", tracejado: false, lente: false });
    expect(p.poligonos[0].pontos).toEqual([[10.0, 100], [10.2, 104], [10.2, 100], [10.0, 98]]);
  });

  it("regra 2: unidade ausente no vizinho acunha no meio do vão", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2), cam("a2", "residual", 3, 2, 6)]),
      furo("B", 10.2, [cam("b1", "residual", 3, 0, 6)]),
    ]);
    const aterro = p.poligonos.find((q) => q.unidadeId === "aterro")!;
    expect(aterro.pontos).toEqual([[10.0, 100], [10.1, 99], [10.0, 98]]);
  });

  it("regra 3: furo mais raso que a unidade prolonga em tracejado", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2), cam("a2", "rocha", 6, 2, 10)]),
      furo("B", 10.2, [cam("b1", "aterro", 1, 0, 1.5)]),
    ]);
    const rocha = p.poligonos.find((q) => q.unidadeId === "rocha")!;
    expect(rocha.tracejado).toBe(true);
    expect(rocha.pontos).toEqual([[10.0, 98], [10.2, 98], [10.2, 90], [10.0, 90]]);
  });

  it("regra 4: lente marcada fecha no meio do vão para os dois lados", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "residual", 3, 0, 6)]),
      furo("B", 10.2, [cam("b1", "residual", 3, 0, 2), cam("b2", "areia", 2, 2, 3, true), cam("b3", "residual", 3, 3, 6)]),
      furo("C", 10.4, [cam("c1", "residual", 3, 0, 6)]),
    ]);
    const lentes = p.poligonos.filter((q) => q.lente);
    expect(lentes).toHaveLength(2);
    expect(lentes.map((l) => l.pontos)).toEqual([
      [[10.1, 97.5], [10.2, 98], [10.2, 97]],
      [[10.2, 98], [10.3, 97.5], [10.2, 97]],
    ]);
  });

  it("regra 4b: unidade fora da ordem estratigráfica vira lente", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "residual", 3, 0, 2), cam("a2", "aterro", 1, 2, 3), cam("a3", "residual", 3, 3, 5)]),
      furo("B", 10.2, [cam("b1", "residual", 3, 0, 5)]),
    ]);
    expect(p.poligonos.find((q) => q.camadaIds.includes("a2"))!.lente).toBe(true);
  });

  it("não classificada nunca correlaciona (vira lente local)", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", null, null, 0, 2)]),
      furo("B", 10.2, [cam("b1", null, null, 0, 2)]),
    ]);
    expect(p.poligonos.every((q) => q.lente)).toBe(true);
  });

  it("regra 5: vão maior que o máximo não interpola e registra vazio", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2)]),
      furo("B", 11.0, [cam("b1", "aterro", 1, 0, 2)]),
    ], { vaoMaxM: 500 });
    expect(p.poligonos).toHaveLength(0);
    expect(p.vazios).toEqual([{ kmDe: 10.0, kmAte: 11.0 }]);
  });

  it("regra 5: vão exatamente igual ao máximo interpola (regra é 'maior que')", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2)]),
      furo("B", 10.5, [cam("b1", "aterro", 1, 0, 2)]),
    ], { vaoMaxM: 500 });
    expect(p.vazios).toEqual([]);
    expect(p.poligonos).toHaveLength(1);
  });

  it("regra 6: NA liga só entre vizinhos com leitura", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 5)], { naProf: 2 }),
      furo("B", 10.2, [cam("b1", "aterro", 1, 0, 5)], { naProf: 3 }),
      furo("C", 10.4, [cam("c1", "aterro", 1, 0, 5)]),
    ]);
    expect(p.na).toEqual([[[10.0, 98], [10.2, 97]]]);
  });

  it("modo profundidade quando algum furo não tem cota, com aviso", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2)]),
      furo("B", 10.2, [cam("b1", "aterro", 1, 0, 2)], { cotaBoca: null }),
    ]);
    expect(p.modo).toBe("profundidade");
    expect(p.poligonos[0].pontos).toEqual([[10.0, 0], [10.2, 0], [10.2, -2], [10.0, -2]]);
    expect(p.avisos.join(" ")).toMatch(/sem cota/i);
  });

  it("aviso quando há cota estimada", () => {
    const p = montarPerfil([furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2)], { cotaEstimada: true })]);
    expect(p.avisos.join(" ")).toMatch(/estimada/i);
  });

  it("Review Focus 3: 0 ou 1 furo, km repetido e entrada fora de ordem não quebram", () => {
    expect(montarPerfil([]).poligonos).toEqual([]);
    expect(montarPerfil([furo("A", 10, [cam("a1", "aterro", 1, 0, 2)])]).poligonos).toEqual([]);
    const p = montarPerfil([
      furo("B", 10.2, [cam("b1", "aterro", 1, 0, 2)]),
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2)]),
      furo("A2", 10.0, [cam("x1", "aterro", 1, 0, 2)]),
    ]);
    expect(p.furos.map((f) => f.id)).toEqual(["A", "A2", "B"]);
    expect(p.poligonos.every((q) => q.pontos.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y)))).toBe(true);
    expect(p.avisos.join(" ")).toMatch(/mesmo km/i);
  });

  it("furo sem camadas ao lado de furo com camadas não quebra e não gera NaN", () => {
    const vazio: FuroPerfil = { id: "V", codigo: "V", km: 10.2, cotaBoca: 100, cotaEstimada: false, profFinal: 5, camadas: [], naProf: null };
    const p = montarPerfil([furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2)]), vazio]);
    // V foi até 5 m (> fim da camada de A): a unidade acunha no meio do vão.
    expect(p.poligonos).toHaveLength(1);
    expect(p.poligonos[0].pontos).toEqual([[10.0, 100], [10.1, 99], [10.0, 98]]);
    // profFinal 0: furo vazio parado acima da unidade prolonga em tracejado.
    const q = montarPerfil([furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2)]), { ...vazio, profFinal: 0 }]);
    expect(q.poligonos[0].tracejado).toBe(true);
    expect(todosFinitos(q)).toBe(true);
    // dois furos sem camadas
    expect(montarPerfil([{ ...vazio, km: 10.0 }, vazio]).poligonos).toEqual([]);
  });

  it("entrada bem formada nunca produz NaN nos pontos (vários cenários)", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2), cam("a2", "residual", 3, 2, 6), cam("a3", null, null, 6, 7)], { naProf: 1, profFinal: 9 }),
      furo("B", 10.2, [cam("b1", "residual", 3, 0, 4), cam("b2", "rocha", 6, 4, 8, true)], { cotaBoca: 103, naProf: 2, profFinal: 12 }),
      furo("C", 10.5, [cam("c1", "aterro", 1, 0, 1)], { cotaBoca: 99, profFinal: 3 }),
    ]);
    expect(p.poligonos.length).toBeGreaterThan(0);
    const todos = [...p.poligonos.flatMap((q) => q.pontos), ...p.na.flat()];
    expect(todos.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
  });

  it("vão de 100 m com km 10.2 e 10.3 interpola apesar do erro de ponto flutuante", () => {
    const p = montarPerfil([
      furo("A", 10.2, [cam("a1", "aterro", 1, 0, 2)]),
      furo("B", 10.3, [cam("b1", "aterro", 1, 0, 2)]),
    ], { vaoMaxM: 100 });
    expect(p.vazios).toEqual([]);
    expect(p.poligonos).toHaveLength(1);
  });

  it("regra 4: camada que reaparece abaixo da lente mantém os ids de todas as camadas fundidas", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "residual", 3, 0, 6)]),
      furo("B", 10.2, [cam("b1", "residual", 3, 0, 2), cam("b2", "areia", 2, 2, 3, true), cam("b3", "residual", 3, 3, 6)]),
      furo("C", 10.4, [cam("c1", "residual", 3, 0, 6)]),
    ]);
    const residuais = p.poligonos.filter((q) => q.unidadeId === "residual");
    expect(residuais).toHaveLength(2);
    expect(residuais[0].camadaIds).toEqual(["a1", "b1", "b3"]);
    expect(residuais[1].camadaIds).toEqual(["b1", "b3", "c1"]);
  });

  it("unidade em A e C, ausente em B profundo: acunha no meio de cada vão", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 2), cam("a2", "residual", 3, 2, 6)]),
      furo("B", 10.2, [cam("b1", "residual", 3, 0, 6)]),
      furo("C", 10.4, [cam("c1", "aterro", 1, 0, 2), cam("c2", "residual", 3, 2, 6)]),
    ]);
    const aterros = p.poligonos.filter((q) => q.unidadeId === "aterro");
    expect(aterros).toHaveLength(2);
    expect(aterros.every((q) => !q.tracejado && !q.lente)).toBe(true);
    expect(arred(aterros[0].pontos)).toEqual([[10.0, 100], [10.1, 99], [10.0, 98]]);
    expect(arred(aterros[1].pontos)).toEqual([[10.3, 99], [10.4, 100], [10.4, 98]]);
  });

  it("regra 3 espelhada: furo raso à esquerda prolonga em tracejado", () => {
    const p = montarPerfil([
      furo("A", 10.0, [cam("a1", "aterro", 1, 0, 1.5)]),
      furo("B", 10.2, [cam("b1", "aterro", 1, 0, 2), cam("b2", "rocha", 6, 2, 10)]),
    ]);
    const rocha = p.poligonos.find((q) => q.unidadeId === "rocha")!;
    expect(rocha.tracejado).toBe(true);
    expect(rocha.pontos).toEqual([[10.0, 98], [10.2, 98], [10.2, 90], [10.0, 90]]);
  });

  it("lente no primeiro e no último furo fecha só em direção ao único vizinho", () => {
    const comLente = (pre: string) => [
      cam(`${pre}1`, "residual", 3, 0, 2), cam(`${pre}2`, "areia", 2, 2, 3, true), cam(`${pre}3`, "residual", 3, 3, 6),
    ];
    const p = montarPerfil([
      furo("A", 10.0, comLente("a")),
      furo("B", 10.2, [cam("b1", "residual", 3, 0, 6)]),
      furo("C", 10.4, comLente("c")),
    ]);
    const lentes = p.poligonos.filter((q) => q.lente);
    expect(lentes).toHaveLength(2);
    expect(arred(lentes[0].pontos)).toEqual([[10.0, 98], [10.1, 97.5], [10.0, 97]]);
    expect(arred(lentes[1].pontos)).toEqual([[10.3, 97.5], [10.4, 98], [10.4, 97]]);
    expect(todosFinitos(p)).toBe(true);
  });
});
