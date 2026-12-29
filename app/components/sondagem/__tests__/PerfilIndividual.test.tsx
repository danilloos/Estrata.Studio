import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { SondagemDetalhe } from "@/lib/sondagem/schema";
import { PerfilIndividual, type UnidadePerfil } from "@/components/sondagem/PerfilIndividual";
import { escalaCompacta } from "@/components/sondagem/escalaCompacta";

const UNIDADES: UnidadePerfil[] = [
  { id: "u-at", codigo: "aterro", nome: "Aterro", ordem: 4, grupo: "aterro", cor_hex: "#b45309", hachura: "cruzado" },
  { id: "u-rm", codigo: "residual_maduro", nome: "Solo residual maduro", ordem: 7, grupo: "residual", cor_hex: "#c2410c", hachura: "inexistente" },
];

const spt = (prof_m: number, g: [number, number, number], pen3 = 15) => ({
  id: `spt-${prof_m}`,
  prof_m,
  golpes_1: g[0],
  golpes_2: g[1],
  golpes_3: g[2],
  pen_1_cm: 15,
  pen_2_cm: 15,
  pen_3_cm: pen3,
  nspt: pen3 === 15 ? g[1] + g[2] : null,
});

function furo(over: Partial<SondagemDetalhe> = {}): SondagemDetalhe {
  return {
    id: "s1",
    codigo: "SP-01",
    tipo: "spt",
    status: "rascunho",
    executora: "GEOBAHIA",
    data_fim: "2026-03-10",
    rodovia: "BR-116/BA",
    km: 56.3,
    lado: "LD",
    prof_final_m: 5,
    cota_boca_m: 250.4,
    cota_origem: "levantamento_rn",
    origem_dado: "concessao",
    longitude: -41.5,
    latitude: -12.25,
    projeto_id: "p1",
    dados: { criterio_paralisacao: "impenetravel_lavagem", data_inicio: "2026-03-09" },
    camadas: [
      { id: "c1", prof_de_m: 0, prof_ate_m: 2, descricao: "Argila siltosa vermelha", origem: "aterro", unidade_id: "u-at" },
      { id: "c2", prof_de_m: 2, prof_ate_m: 5, descricao: "Silte arenoso variegado", origem: "residual", unidade_id: "u-rm" },
    ],
    spt: [spt(1, [2, 3, 4]), spt(2, [5, 6, 7]), spt(3, [20, 30, 40])],
    lavagem: [],
    na: [{ id: "n1", tipo: "inicial", nao_encontrado: false, prof_na_m: 2.3 }],
    manobras: [],
    dcp: [],
    anexos: [],
    ...over,
  };
}

describe("PerfilIndividual", () => {
  it("2 camadas e 3 cravações: 2 rect[data-camada], 3 circle[data-nspt]", () => {
    const { container } = render(<PerfilIndividual sondagem={furo()} unidades={UNIDADES} />);
    expect(container.querySelectorAll("rect[data-camada]")).toHaveLength(2);
    expect(container.querySelectorAll("circle[data-nspt]")).toHaveLength(3);
    expect(container.querySelectorAll("[data-impenetravel]")).toHaveLength(0);
  });

  it("N acima de 50 fica no limite do eixo com o número escrito", () => {
    const { container } = render(<PerfilIndividual sondagem={furo()} unidades={UNIDADES} />);
    const alto = container.querySelector('circle[data-nspt="70"]')!;
    const limite = container.querySelector('circle[data-nspt="13"]')!;
    expect(Number(alto.getAttribute("cx"))).toBeGreaterThan(Number(limite.getAttribute("cx")));
    expect(screen.getByText("70")).toBeInTheDocument();
  });

  it("cravação com pen_3_cm = 12 vira marca de impenetrável com o registro bruto", () => {
    const s = furo({ spt: [...furo().spt, spt(4, [10, 18, 30], 12)] });
    const { container } = render(<PerfilIndividual sondagem={s} unidades={UNIDADES} />);
    expect(container.querySelectorAll("circle[data-nspt]")).toHaveLength(3);
    expect(container.querySelectorAll("[data-impenetravel]")).toHaveLength(1);
    expect(screen.getByText("30/12")).toBeInTheDocument();
  });

  it("boca contínua com cota levantada; tracejada e rotulada com cota de MDT", () => {
    const { container, rerender } = render(<PerfilIndividual sondagem={furo()} unidades={UNIDADES} />);
    expect(container.querySelector("[data-boca]")!.getAttribute("stroke-dasharray")).toBeNull();
    expect(container.querySelector("[data-escala-cota]")).not.toBeNull();

    rerender(<PerfilIndividual sondagem={furo({ cota_origem: "mdt" })} unidades={UNIDADES} />);
    expect(container.querySelector("[data-boca]")!.getAttribute("stroke-dasharray")).toBeTruthy();
    expect(screen.getByText(/cota estimada/)).toBeInTheDocument();
  });

  it("sem cota, sem escala de cota", () => {
    const { container } = render(
      <PerfilIndividual sondagem={furo({ cota_boca_m: null, cota_origem: null })} unidades={UNIDADES} />
    );
    expect(container.querySelector("[data-escala-cota]")).toBeNull();
  });

  it("NA: ▽ para leitura inicial e texto para não encontrado", () => {
    const s = furo({
      na: [
        { id: "n1", tipo: "inicial", nao_encontrado: false, prof_na_m: 2.3 },
        { id: "n2", tipo: "24h", nao_encontrado: true, prof_na_m: null },
      ],
    });
    const { container } = render(<PerfilIndividual sondagem={s} unidades={UNIDADES} />);
    expect(container.querySelectorAll("[data-na]")).toHaveLength(1);
    expect(screen.getByText(/NA não encontrado/)).toBeInTheDocument();
  });

  it("hachura por padrão SVG; desconhecida cai para cor sólida; sem unidade = cinza", () => {
    const s = furo({
      camadas: [
        ...furo().camadas.slice(0, 1),
        { id: "c2", prof_de_m: 2, prof_ate_m: 3, descricao: "x", unidade_id: "u-rm" },
        { id: "c3", prof_de_m: 3, prof_ate_m: 5, descricao: "y", unidade_id: null },
      ],
    });
    const { container } = render(<PerfilIndividual sondagem={s} unidades={UNIDADES} />);
    expect(container.querySelector('rect[data-camada="c1"]')!.getAttribute("fill")).toMatch(/^url\(#/);
    expect(container.querySelector('rect[data-camada="c2"]')!.getAttribute("fill")).toBe("#c2410c");
    expect(container.querySelector('rect[data-camada="c3"]')!.getAttribute("fill")).toBe("#d1d5db");
  });

  it.each(["constructor", "toString", "__proto__"])("hachura '%s' (chave do protótipo) cai para cor sólida", (nome) => {
    const unidades: UnidadePerfil[] = [{ ...UNIDADES[0], hachura: nome }];
    const s = furo({ camadas: [{ id: "c1", prof_de_m: 0, prof_ate_m: 5, descricao: "x", unidade_id: "u-at" }] });
    const { container } = render(<PerfilIndividual sondagem={s} unidades={unidades} />);
    expect(container.querySelector('rect[data-camada="c1"]')!.getAttribute("fill")).toBe("#b45309");
    expect(container.querySelectorAll("pattern")).toHaveLength(0);
  });

  it("duas cravações na mesma profundidade não repetem key do React", () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const s = furo({
      spt: [{ ...spt(1, [2, 3, 4]), id: "a" }, { ...spt(1, [5, 6, 7]), id: "b" }, { ...spt(2, [3, 3, 3], 12), id: "c" }, { ...spt(2, [4, 4, 4], 10), id: "d" }],
    });
    const { container } = render(<PerfilIndividual sondagem={s} unidades={UNIDADES} />);
    expect(container.querySelectorAll("circle[data-nspt]")).toHaveLength(2);
    expect(container.querySelectorAll("[data-impenetravel]")).toHaveLength(2);
    expect(erro.mock.calls.filter((c) => String(c[0]).includes("same key"))).toHaveLength(0);
    erro.mockRestore();
  });

  it("duas instâncias na mesma página não repetem id", () => {
    const { container } = render(
      <>
        <PerfilIndividual sondagem={furo()} unidades={UNIDADES} />
        <PerfilIndividual sondagem={furo()} unidades={UNIDADES} compacto />
      </>
    );
    const ids = Array.from(container.querySelectorAll("[id]")).map((e) => e.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("compacto descarta a coluna de descrição", () => {
    render(<PerfilIndividual sondagem={furo()} unidades={UNIDADES} compacto />);
    expect(screen.queryByText("Argila siltosa vermelha")).toBeNull();
  });

  it("furo sem camadas mostra estado vazio dentro do desenho", () => {
    const { container } = render(
      <PerfilIndividual sondagem={furo({ camadas: [], spt: [], na: [] })} unidades={[]} />
    );
    expect(container.querySelector("svg")).not.toBeNull();
    expect(screen.getByText("Nenhuma camada lançada")).toBeInTheDocument();
  });

  it("rotativa: barras de recuperação e RQD por manobra", () => {
    const s = furo({
      tipo: "rotativa",
      spt: [],
      manobras: [{ id: "m1", prof_de_m: 3, prof_ate_m: 4.5, recuperacao_pct: 80, rqd_pct: 45 }],
    });
    const { container } = render(<PerfilIndividual sondagem={s} unidades={UNIDADES} />);
    expect(container.querySelector('[data-recuperacao="80"]')).not.toBeNull();
    expect(container.querySelector('[data-rqd="45"]')).not.toBeNull();
  });

  it("pavimento: coluna de função e material", () => {
    const s = furo({
      tipo: "pavimento",
      spt: [],
      prof_final_m: 0.6,
      camadas: [{ id: "c1", prof_de_m: 0, prof_ate_m: 0.6, descricao: "CBUQ", funcao_pavimento: "revestimento", material_pavimento: "CA" }],
    });
    render(<PerfilIndividual sondagem={s} unidades={UNIDADES} />);
    expect(screen.getByText("Revestimento")).toBeInTheDocument();
    expect(screen.getByText("CA")).toBeInTheDocument();
  });

  it("escala mínima de 40 px/m: furo de 30 m tem altura útil ≥ 1200", () => {
    const { container } = render(
      <PerfilIndividual sondagem={furo({ prof_final_m: 30 })} unidades={UNIDADES} />
    );
    const vb = container.querySelector("svg")!.getAttribute("viewBox")!.split(" ").map(Number);
    expect(vb[2]).toBe(720);
    expect(vb[3]).toBeGreaterThanOrEqual(1200);
  });

  it("escalaCompacta: 240 / prof, limitada entre 8 e 40 px/m", () => {
    expect(escalaCompacta(30)).toBe(8);
    expect(escalaCompacta(10)).toBe(24);
    expect(escalaCompacta(2)).toBe(40);
    expect(escalaCompacta(100)).toBe(8);
  });

  it("compacto com pxPorMetro = escalaCompacta(30): furo de 30 m desenha cerca de 240 px de perfil", () => {
    const { container } = render(
      <PerfilIndividual sondagem={furo({ prof_final_m: 30 })} unidades={UNIDADES} compacto pxPorMetro={escalaCompacta(30)} />
    );
    const alt = Number(container.querySelector("svg")!.getAttribute("viewBox")!.split(" ")[3]);
    // 240 px de perfil + título/boca/margens (~74 px)
    expect(alt).toBeGreaterThanOrEqual(240);
    expect(alt).toBeLessThan(240 + 100);
  });

  it("compacto sem pxPorMetro mantém o mínimo de 40 px/m", () => {
    const { container } = render(<PerfilIndividual sondagem={furo({ prof_final_m: 30 })} unidades={UNIDADES} compacto />);
    const alt = Number(container.querySelector("svg")!.getAttribute("viewBox")!.split(" ")[3]);
    expect(alt).toBeGreaterThanOrEqual(1200);
  });

  it("pxPorMetro é ignorado fora do modo compacto", () => {
    const { container } = render(<PerfilIndividual sondagem={furo({ prof_final_m: 30 })} unidades={UNIDADES} pxPorMetro={8} />);
    const alt = Number(container.querySelector("svg")!.getAttribute("viewBox")!.split(" ")[3]);
    expect(alt).toBeGreaterThanOrEqual(1200);
  });

  it("rotuloAcessivel substitui o aria-label padrão; role=img permanece", () => {
    const { container, rerender } = render(<PerfilIndividual sondagem={furo()} unidades={UNIDADES} compacto />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe("Perfil individual do furo SP-01");
    rerender(<PerfilIndividual sondagem={furo()} unidades={UNIDADES} compacto rotuloAcessivel="Perfil do furo SP-01: solo até 5 m" />);
    expect(container.querySelector("svg")!.getAttribute("aria-label")).toBe("Perfil do furo SP-01: solo até 5 m");
  });
});

describe("testemunho no perfil individual", () => {
  it("mostra função e material da camada, como na janela", () => {
    const camadas = [{ id: "c1", prof_de_m: 0, prof_ate_m: 5, descricao: "CBUQ", funcao_pavimento: "revestimento", material_pavimento_cod: "concreto_asfaltico" }];
    const { container } = render(<PerfilIndividual sondagem={furo({ tipo: "testemunho", spt: [], na: [], camadas })} unidades={[]} />);
    expect(container.textContent).toContain("Revestimento");
    expect(container.textContent).toMatch(/Concreto/);
  });
});

describe("PerfilIndividual — furo raso de pavimento", () => {
  const raso = (tipo: "pavimento" | "poco_inspecao") => furo({
    tipo,
    spt: [],
    na: [],
    cota_boca_m: null,
    prof_final_m: 0.5,
    camadas: [
      { id: "a", prof_de_m: 0, prof_ate_m: 0.05, descricao: "Capa", funcao_pavimento: "revestimento", material_pavimento_cod: "concreto_asfaltico" },
      { id: "b", prof_de_m: 0.05, prof_ate_m: 0.2, descricao: "Brita", funcao_pavimento: "base", material_pavimento_cod: "brita_graduada" },
      { id: "c", prof_de_m: 0.2, prof_ate_m: 0.5, descricao: "Argila", funcao_pavimento: "subleito" },
    ],
  });
  const altura = (id: string) => Number(document.querySelector(`rect[data-camada="${id}"]`)!.getAttribute("height"));

  it("a camada de 5 cm tem altura para função e material, e a régua marca de 10 em 10 cm", () => {
    const { container } = render(<PerfilIndividual sondagem={raso("pavimento")} unidades={[]} />);
    expect(altura("a")).toBeGreaterThanOrEqual(26);
    expect(altura("b") / altura("a")).toBeCloseTo(3, 5);
    expect(container.textContent).toContain("0,3");
  });

  it("os outros furos ficam na escala de sempre", () => {
    render(<PerfilIndividual sondagem={raso("poco_inspecao")} unidades={[]} />);
    expect(altura("b")).toBeCloseTo(0.15 * 40, 5);
  });
});
