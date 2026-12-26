import { describe, it, expect } from "vitest";
import { ordenarDeslocamentos, type Deslocamento, type Intervalo } from "../ordem_camadas";

const d = (id: string, antes: [number, number], depois: [number, number]): Deslocamento => ({
  id,
  antes: { de: antes[0], ate: antes[1] },
  depois: { de: depois[0], ate: depois[1] },
});

/** Executa os passos como o banco: nenhuma camada pode encostar em outra em nenhum momento. */
function executar(ds: Deslocamento[]): Record<string, Intervalo> {
  const pos = new Map(ds.map((x) => [x.id, x.antes]));
  for (const p of ordenarDeslocamentos(ds)) {
    for (const [id, o] of pos) {
      if (id !== p.id && p.de < o.ate && o.de < p.ate) throw new Error(`${p.id} sobrepõe ${id}`);
    }
    pos.set(p.id, { de: p.de, ate: p.ate });
  }
  return Object.fromEntries(pos);
}

describe("ordenarDeslocamentos", () => {
  it.each<[string, Deslocamento[]]>([
    ["divisa que desce", [d("a", [0, 0.1], [0, 0.12]), d("b", [0.1, 0.3], [0.12, 0.3])]],
    ["divisa que sobe", [d("a", [0, 0.12], [0, 0.1]), d("b", [0.12, 0.3], [0.1, 0.3])]],
    ["pilha inteira empurrada para baixo", [d("a", [0, 0.1], [0.2, 0.3]), d("b", [0.1, 0.2], [0.3, 0.4]), d("c", [0.2, 0.3], [0.4, 0.5])]],
    ["duas camadas trocadas de lugar", [d("a", [0, 0.1], [0.1, 0.2]), d("b", [0.1, 0.2], [0, 0.1])]],
    ["três em rodízio", [d("a", [0, 1], [1, 2]), d("b", [1, 2], [2, 3]), d("c", [2, 3], [0, 1])]],
  ])("%s: termina no intervalo novo sem sobreposição no caminho", (_n, ds) => {
    expect(executar(ds)).toEqual(Object.fromEntries(ds.map((x) => [x.id, x.depois])));
  });

  it("só usa lugar provisório quando há troca: a divisa que anda grava cada camada uma vez", () => {
    const passos = ordenarDeslocamentos([d("a", [0, 0.1], [0, 0.12]), d("b", [0.1, 0.3], [0.12, 0.3])]);
    expect(passos.map((p) => [p.id, p.final])).toEqual([["b", true], ["a", true]]);
  });
});
