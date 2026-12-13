import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import type { SondagemDetalhe } from "@/lib/sondagem/schema";
import { PerfilIndividual } from "@/components/sondagem/PerfilIndividual";
import { escalaCompacta } from "@/components/sondagem/escalaCompacta";

/** T-281 Z2 (D11): no perfil compacto, texto que não cabe na camada é omitido; nunca se desenha um sobre o outro. */

const camada = (id: string, de: number, ate: number, funcao: string, material: string) => ({
  id, prof_de_m: de, prof_ate_m: ate, descricao: id, funcao_pavimento: funcao, material_pavimento: material,
});

function furoRaso(): SondagemDetalhe {
  return {
    id: "s1", codigo: "PP-01", tipo: "pavimento", status: "rascunho", executora: null, data_fim: null,
    rodovia: "BR-116/BA", km: 1, lado: null, prof_final_m: 1, cota_boca_m: null, cota_origem: null,
    origem_dado: "concessao", longitude: -41.5, latitude: -12.25, projeto_id: "p1", dados: {},
    camadas: [
      camada("c1", 0, 0.25, "revestimento", "CA"),
      camada("c2", 0.25, 0.5, "base", "BGS"),
      camada("c3", 0.5, 0.75, "sub_base", "SS"),
      camada("c4", 0.75, 1, "subleito", "Solo"),
    ],
    spt: [], lavagem: [], na: [], manobras: [], dcp: [], anexos: [],
  } as unknown as SondagemDetalhe;
}

const yDe = (el: Element) => Number(el.getAttribute("y"));
/** `<text>` da coluna função/material: o que contém o nome de função ou o material. */
function textosDaColuna(container: HTMLElement): Element[] {
  return [...container.querySelectorAll("svg text")].filter((t) =>
    /Revestimento|Base|Sub-base|Subleito|^CA$|BGS|^SS$|^Solo$/.test(t.textContent ?? ""),
  );
}

describe("PerfilIndividual compacto: rótulos que não cabem são omitidos", () => {
  it("furo raso (4 camadas em 1 m, 10 px por camada): nenhum rótulo de função/material, nenhum texto sobreposto", () => {
    const { container } = render(<PerfilIndividual sondagem={furoRaso()} unidades={[]} compacto pxPorMetro={escalaCompacta(1)} />);
    expect(container.querySelectorAll("rect[data-camada]")).toHaveLength(4);
    expect(textosDaColuna(container)).toHaveLength(0);
  });

  it("camada de 15 px: uma linha só (a função); o material não é desenhado por cima", () => {
    const { container } = render(<PerfilIndividual sondagem={furoRaso()} unidades={[]} compacto pxPorMetro={60} />);
    const textos = textosDaColuna(container);
    expect(textos.map((t) => t.textContent)).toEqual(["Revestimento", "Base", "Sub-base", "Subleito"]);
    for (const t of textos) expect(t.querySelectorAll("tspan")).toHaveLength(1);
    const ys = textos.map(yDe);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(13);
  });

  it("camada de 30 px: função e material em duas linhas, cada uma na sua altura", () => {
    const { container } = render(<PerfilIndividual sondagem={furoRaso()} unidades={[]} compacto pxPorMetro={120} />);
    const textos = textosDaColuna(container);
    expect(textos).toHaveLength(4);
    for (const t of textos) {
      const tsp = [...t.querySelectorAll("tspan")];
      expect(tsp.map((x) => x.getAttribute("dy"))).toEqual([null, "13"]);
      expect(tsp.every((x) => x.getAttribute("dx") === null)).toBe(true);
    }
  });

  it("furo fundo (35 m a 8 px/m): rótulos de profundidade com pelo menos 11 px entre si", () => {
    const s = { ...furoRaso(), prof_final_m: 35, camadas: [camada("c1", 0, 35, "base", "BGS")] } as unknown as SondagemDetalhe;
    const { container } = render(<PerfilIndividual sondagem={s} unidades={[]} compacto pxPorMetro={escalaCompacta(35)} />);
    const rotulos = [...container.querySelector('g[font-size="9.5"]')!.querySelectorAll('text[text-anchor="end"]')]
      .filter((t) => /^\d+$/.test(t.textContent ?? ""));
    expect(rotulos.length).toBeGreaterThan(3);
    const ys = rotulos.map(yDe);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(11);
  });

  it("perfil completo (não compacto) segue com todos os rótulos de metro", () => {
    const s = { ...furoRaso(), prof_final_m: 5, camadas: [camada("c1", 0, 5, "base", "BGS")] } as unknown as SondagemDetalhe;
    const { container } = render(<PerfilIndividual sondagem={s} unidades={[]} />);
    const rotulos = [...container.querySelector('g[font-size="9.5"]')!.querySelectorAll('text[text-anchor="end"]')]
      .filter((t) => /^\d+$/.test(t.textContent ?? ""));
    expect(rotulos.map((t) => t.textContent)).toEqual(["0", "1", "2", "3", "4", "5"]);
  });
});

describe("PerfilIndividual compacto: rótulos de profundidade", () => {
  it("furo de 35 m (8 px/m): rótulos de 5 em 5 m, a 40 px um do outro", () => {
    const f = { ...furoRaso(), prof_final_m: 35, camadas: [camada("c1", 0, 35, "subleito", "Solo")] } as unknown as SondagemDetalhe;
    const { container } = render(<PerfilIndividual sondagem={f} unidades={[]} compacto pxPorMetro={escalaCompacta(35)} />);
    const g = container.querySelector("g[font-size='9.5']")!;
    const rotulos = [...g.querySelectorAll("text")].map((t) => t.textContent);
    expect(rotulos).toEqual(["0", "5", "10", "15", "20", "25", "30", "35"]);
  });
});

