import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PerfilGrafico, LARGURA_SVG, ESTILO_FAIXA } from "../PerfilGrafico";
import { calcularEscala } from "@/lib/domain/cadastro/perfil_desenho";
import type { PontoProjetoIntervalo } from "@/lib/domain/cadastro/perfil_intervalo";

const escala = calcularEscala(
  { kmMin: 0, kmMax: 6, cotaMin: 100, cotaMax: 106 },
  {
    largura: LARGURA_SVG,
    alturaPadrao: 300,
    alturaMin: 200,
    alturaMax: 700,
    margem: { esq: 64, dir: 16, topo: 12, base: 40 },
    exagero10: false,
  },
);
// passo de 0,1 km: menor que o limite do banco, então a linha só quebra por causa da obra
const terreno = Array.from({ length: 61 }, (_, i) => ({ km: i / 10, cota: 100 + i / 10 }));
const projeto = (km: number, cota: number, trecho = "XX000"): PontoProjetoIntervalo => ({
  km,
  cota,
  trecho,
  kmSnv: km,
  comp_curva_m: 0,
  rampa_entrada_pct: null,
  rampa_saida_pct: null,
});
const base = {
  rotulo: "km 0,000 a 6,000",
  escala,
  topografia: terreno,
  projeto: [] as PontoProjetoIntervalo[],
  mostrarProjeto: true,
  faixas: [],
  ativo: null,
  onAtivar: () => {},
  rotuloCota: "Cota (m)",
};

describe("PerfilGrafico com obra de arte", () => {
  it("sem a prop de obras: uma polilinha só e nenhuma barra", () => {
    const { container } = render(<PerfilGrafico {...base} />);
    expect(container.querySelectorAll('[data-testid="serie-topografia"] polyline')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid^="barra-obra-"]')).toHaveLength(0);
  });

  it("com uma obra: linha em duas partes e, acima da barra, o nome e a extensão", () => {
    const obras = [{ kmInicial: 2, kmFinal: 4, nome: "Ponte do Rio Claro", tipo: "ponte", extensaoM: 120 }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(container.querySelectorAll('[data-testid="serie-topografia"] polyline:not([data-sob-obra])')).toHaveLength(2);
    const barra = container.querySelector('[data-testid="barra-obra-0"]');
    expect(barra).not.toBeNull();
    expect(barra!.querySelector("title")!.textContent).toContain("Ponte do Rio Claro");
    expect(screen.getByText("Ponte do Rio Claro · 120 m")).toBeTruthy();
  });

  it("o texto fica acima da barra, não dentro dela", () => {
    const obras = [{ kmInicial: 2, kmFinal: 4, nome: "Ponte do Rio Claro", tipo: "ponte", extensaoM: 120 }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    const barra = container.querySelector('[data-testid="barra-obra-0"]')!;
    const yBarra = Number(barra.querySelector("rect")!.getAttribute("y"));
    const yTexto = Number(barra.querySelector("text")!.getAttribute("y"));
    expect(yTexto).toBeLessThan(yBarra);
  });

  it("a extensão sai como inteiro arredondado em pt-BR", () => {
    const obras = [{ kmInicial: 2, kmFinal: 4, nome: "Ponte", tipo: "ponte", extensaoM: 1234.56 }];
    render(<PerfilGrafico {...base} obras={obras} />);
    expect(screen.getByText("Ponte · 1.235 m")).toBeTruthy();
  });

  it("obra estreita e sozinha: o nome e a extensão aparecem acima, mesmo mais largos que a barra", () => {
    const obras = [{ kmInicial: 2.95, kmFinal: 3.0, nome: "Ponte do Rio Exemplo", tipo: "ponte", extensaoM: 120 }];
    render(<PerfilGrafico {...base} obras={obras} />);
    expect(screen.getByText("Ponte do Rio Exemplo · 120 m")).toBeTruthy();
  });

  it("vizinha perto, sem espaço para o nome: o tipo e a extensão", () => {
    const obras = [
      { kmInicial: 1.95, kmFinal: 2.05, nome: "Ponte do Rio Exemplo", tipo: "ponte", extensaoM: 120 },
      { kmInicial: 2.95, kmFinal: 3.05, nome: "Viaduto do Trevo Exemplo", tipo: "viaduto", extensaoM: 80 },
    ];
    render(<PerfilGrafico {...base} obras={obras} />);
    expect(screen.getByText("Ponte · 120 m")).toBeTruthy();
    expect(screen.getByText("Viaduto · 80 m")).toBeTruthy();
    expect(screen.queryByText(/Exemplo · /)).toBeNull();
  });

  it("vizinhas coladas: nenhum texto, e o nome completo e a extensão ficam no título acessível", () => {
    const obras = [
      { kmInicial: 2.95, kmFinal: 3.0, nome: "Ponte do Rio Exemplo", tipo: "ponte", extensaoM: 120 },
      { kmInicial: 3.15, kmFinal: 3.2, nome: "Viaduto Exemplo", tipo: "viaduto", extensaoM: 80 },
    ];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(container.querySelector('[data-testid="barra-obra-0"] text')).toBeNull();
    expect(container.querySelector('[data-testid="barra-obra-1"] text')).toBeNull();
    const titulo = container.querySelector('[data-testid="barra-obra-0"] title')!.textContent;
    expect(titulo).toContain("Ponte do Rio Exemplo");
    expect(titulo).toContain("120 m");
  });

  it("a barra é focável, para o nome aparecer no foco (toque ou teclado)", () => {
    const obras = [{ kmInicial: 2.95, kmFinal: 3.0, nome: "Ponte do Rio Exemplo", tipo: "ponte", extensaoM: 120 }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(container.querySelector('[data-testid="barra-obra-0"]')!.getAttribute("tabindex")).toBe("0");
  });

  it("passarela sem extensão no inventário: só o nome, sem ' · m'", () => {
    const obras = [{ kmInicial: 2, kmFinal: 4, nome: "Passarela do Bairro", tipo: "passarela", extensaoM: null }];
    render(<PerfilGrafico {...base} obras={obras} />);
    expect(screen.getByText("Passarela do Bairro")).toBeTruthy();
  });

  it("passarela: barra tracejada com o tipo no texto acessível e a linha do terreno inteira", () => {
    const obras = [{ kmInicial: 2.5, kmFinal: 3.5, nome: "Passarela do Bairro", tipo: "passarela" }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(container.querySelectorAll('[data-testid="serie-topografia"] polyline')).toHaveLength(1);
    const barra = container.querySelector('[data-testid="barra-obra-0"]')!;
    expect(barra.getAttribute("aria-label")).toBe("Passarela: Passarela do Bairro, km 2,500 a 3,500. Terreno não interrompido.");
    expect(barra.querySelector("rect")!.getAttribute("stroke-dasharray")).toBeTruthy();
  });

  it("ponte: texto acessível diz o tipo e que o terreno é interrompido; contorno contínuo", () => {
    const obras = [{ kmInicial: 2.5, kmFinal: 3.5, nome: "Ponte do Rio Exemplo", tipo: "ponte" }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    const barra = container.querySelector('[data-testid="barra-obra-0"]')!;
    expect(barra.getAttribute("aria-label")).toBe("Ponte: Ponte do Rio Exemplo, km 2,500 a 3,500. Terreno interrompido.");
    expect(barra.querySelector("rect")!.getAttribute("stroke-dasharray")).toBeNull();
  });

  it("com extensão: o texto acessível diz a extensão do inventário", () => {
    const obras = [{ kmInicial: 2.5, kmFinal: 3.5, nome: "Ponte do Rio Exemplo", tipo: "ponte", extensaoM: 120 }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(container.querySelector('[data-testid="barra-obra-0"]')!.getAttribute("aria-label")).toBe(
      "Ponte: Ponte do Rio Exemplo, extensão 120 m, km 2,500 a 3,500. Terreno interrompido."
    );
  });

  it("obra sem nome: a barra mostra o tipo", () => {
    const obras = [{ kmInicial: 2.5, kmFinal: 3.5, nome: "", tipo: "viaduto" }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(screen.getByText("Viaduto")).toBeTruthy();
    expect(container.querySelector('[data-testid="barra-obra-0"]')!.getAttribute("aria-label")).toBe("Viaduto, km 2,500 a 3,500. Terreno interrompido.");
  });

  it("folga de 10 m: o ponto a 8 m da ponta da ponte sai da linha", () => {
    const comPontoPerto = [...terreno, { km: 2.492, cota: 102.492 }].sort((a, b) => a.km - b.km);
    const obras = [{ kmInicial: 2.5, kmFinal: 3.5, nome: "Ponte", tipo: "ponte" }];
    const { container } = render(<PerfilGrafico {...base} topografia={comPontoPerto} obras={obras} />);
    // km 0 a 2,4 são 25 pontos; o de 2,492 ficaria como 26º sem a folga
    const primeira = container.querySelectorAll('[data-testid="serie-topografia"] polyline:not([data-sob-obra])')[0].getAttribute("points")!.trim().split(" ");
    expect(primeira).toHaveLength(25);
  });
});

describe("PerfilGrafico: toda barra se identifica", () => {
  const coladas = [
    { kmInicial: 2.95, kmFinal: 3.0, nome: "Ponte do Rio Exemplo", tipo: "ponte", extensaoM: 120 },
    { kmInicial: 3.15, kmFinal: 3.2, nome: "Viaduto Exemplo", tipo: "viaduto", extensaoM: 80 },
  ];

  it("sem espaço na barra: focar mostra o nome completo e a extensão acima dela", () => {
    const { container } = render(<PerfilGrafico {...base} obras={coladas} />);
    const barra = container.querySelector('[data-testid="barra-obra-0"]')!;
    expect(barra.querySelector("text")).toBeNull();
    fireEvent.focus(barra);
    expect(screen.getByText("Ponte do Rio Exemplo · 120 m")).toBeTruthy();
    fireEvent.blur(barra);
    expect(screen.queryByText("Ponte do Rio Exemplo · 120 m")).toBeNull();
  });

  it("só tipo e extensão na barra: tocar mostra o nome completo", () => {
    const obras = [
      { kmInicial: 1.95, kmFinal: 2.05, nome: "Ponte do Rio Exemplo", tipo: "ponte", extensaoM: 120 },
      { kmInicial: 2.95, kmFinal: 3.05, nome: "Viaduto do Trevo Exemplo", tipo: "viaduto", extensaoM: 80 },
    ];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    fireEvent.click(container.querySelector('[data-testid="barra-obra-1"]')!);
    expect(screen.getByText("Viaduto do Trevo Exemplo · 80 m")).toBeTruthy();
  });

  it("cada barra tem um elemento transparente de 44 px de altura como área de toque, sem tirar o foco nem o aria-label", () => {
    const obras = [{ kmInicial: 2.95, kmFinal: 3.0, nome: "Ponte do Rio Exemplo", tipo: "ponte", extensaoM: 120 }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    const barra = container.querySelector('[data-testid="barra-obra-0"]')!;
    const alvo = barra.querySelector("[data-alvo-toque]")!;
    expect(alvo).not.toBeNull();
    expect(Number(alvo.getAttribute("height"))).toBeGreaterThanOrEqual(44);
    expect(Number(alvo.getAttribute("width"))).toBeGreaterThanOrEqual(44);
    expect(alvo.getAttribute("fill")).toBe("transparent");
    expect(barra.getAttribute("aria-label")).toMatch(/^Ponte: Ponte do Rio Exemplo/);
    expect(barra.getAttribute("tabindex")).toBe("0");
    // a barra desenhada segue sendo o primeiro retângulo
    expect(barra.querySelector("rect")!.hasAttribute("data-alvo-toque")).toBe(false);
  });
});

describe("PerfilGrafico: terreno primitivo sob a obra", () => {
  const obras = [{ kmInicial: 2, kmFinal: 4, nome: "Ponte teste", tipo: "ponte", extensaoM: 200 }];

  it("a topografia não é cortada: o trecho sob a ponte vai tracejado, o resto como antes", () => {
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    const sob = container.querySelectorAll('[data-testid="serie-topografia"] polyline[data-sob-obra]');
    expect(sob).toHaveLength(1);
    expect(sob[0].getAttribute("stroke-dasharray")).toBeTruthy();
    expect(container.querySelectorAll('[data-testid="serie-topografia"] polyline:not([data-sob-obra])')).toHaveLength(2);
  });

  it("passarela: a topografia segue inteira, sem trecho tracejado", () => {
    const o = [{ kmInicial: 2, kmFinal: 4, nome: "Passarela teste", tipo: "passarela", extensaoM: 200 }];
    const { container } = render(<PerfilGrafico {...base} obras={o} />);
    expect(container.querySelectorAll('[data-testid="serie-topografia"] polyline')).toHaveLength(1);
    expect(container.querySelectorAll("polyline[data-sob-obra]")).toHaveLength(0);
  });
});

describe("PerfilGrafico: cores e traços", () => {
  it("terreno: linha contínua chart-teal com área chart-cyan translúcida; sem cenário Planejado/Executado", () => {
    const { container } = render(<PerfilGrafico {...base} />);
    const linha = container.querySelector('[data-testid="serie-topografia"]')!;
    expect(linha.getAttribute("class")).toContain("text-chart-teal");
    expect(linha.querySelector("polyline")!.getAttribute("stroke-dasharray")).toBeNull();
    const area = container.querySelector('[data-testid="area-terreno"]')!;
    expect(area.getAttribute("class")).toContain("text-chart-cyan");
    expect(Number(area.querySelector("path")!.getAttribute("fill-opacity"))).toBeGreaterThan(0);
    expect(Number(area.querySelector("path")!.getAttribute("fill-opacity"))).toBeLessThan(1);
    expect(container.querySelector('[data-testid="serie-PLANEJADO"]')).toBeNull();
    expect(container.querySelector('[data-testid="serie-EXECUTADO"]')).toBeNull();
  });

  it("projeto a executar: chart-iris tracejado, só quando há ponto e está ligado", () => {
    const pts = [projeto(1, 101), projeto(3, 102)];
    const { container, rerender } = render(<PerfilGrafico {...base} projeto={pts} />);
    const s = container.querySelector('[data-testid="serie-projeto"]')!;
    expect(s.getAttribute("class")).toContain("text-chart-iris");
    expect(s.querySelector("polyline")!.getAttribute("stroke-dasharray")).toBe("8 5");
    rerender(<PerfilGrafico {...base} projeto={pts} mostrarProjeto={false} />);
    expect(container.querySelector('[data-testid="serie-projeto"]')).toBeNull();
    rerender(<PerfilGrafico {...base} projeto={[]} />);
    expect(container.querySelector('[data-testid="serie-projeto"]')).toBeNull();
  });

  it("o projeto quebra entre pontos de trechos SNV diferentes com vão maior que 0,2 km, sem salto falso", () => {
    const pts = [projeto(1, 101, "A"), projeto(1.1, 101.2, "A"), projeto(3, 102, "B"), projeto(3.1, 102.2, "B")];
    const { container } = render(<PerfilGrafico {...base} projeto={pts} />);
    expect(container.querySelectorAll('[data-testid="serie-projeto"] polyline')).toHaveLength(2);
  });

  it("no mesmo trecho o projeto continua ligado mesmo com PIVs afastados", () => {
    const pts = [projeto(1, 101, "A"), projeto(3, 102, "A")];
    const { container } = render(<PerfilGrafico {...base} projeto={pts} />);
    expect(container.querySelectorAll('[data-testid="serie-projeto"] polyline')).toHaveLength(1);
  });

  it("ponte e viaduto em chart-plum; passarela em chart-saffron, com contornos diferentes", () => {
    const obras = [
      { kmInicial: 1, kmFinal: 1.5, nome: "A", tipo: "ponte" },
      { kmInicial: 2, kmFinal: 2.5, nome: "B", tipo: "viaduto" },
      { kmInicial: 4, kmFinal: 4.5, nome: "C", tipo: "passarela" },
    ];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    const cls = (i: number) => container.querySelector(`[data-testid="barra-obra-${i}"]`)!.getAttribute("class")!;
    expect(cls(0)).toContain("text-chart-plum");
    expect(cls(1)).toContain("text-chart-plum");
    expect(cls(2)).toContain("text-chart-saffron");
    const dash = (i: number) => container.querySelector(`[data-testid="barra-obra-${i}"] rect`)!.getAttribute("stroke-dasharray");
    expect(dash(0)).toBeNull();
    expect(dash(2)).toBeTruthy();
  });

  it("corte e aterro: faixas pintadas entre as linhas, uma por tipo, com cor e padrão", () => {
    const faixas = [
      { tipo: "corte" as const, pontos: [{ km: 1, terreno: 102, projeto: 101 }, { km: 2, terreno: 103, projeto: 102 }] },
      { tipo: "aterro" as const, pontos: [{ km: 2, terreno: 101, projeto: 102 }, { km: 3, terreno: 101, projeto: 103 }] },
    ];
    const { container } = render(<PerfilGrafico {...base} faixas={faixas} />);
    expect(container.querySelectorAll('[data-testid="faixa-corte"] path')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="faixa-aterro"] path')).toHaveLength(1);
    expect(container.querySelector('[data-testid="faixa-corte"]')!.getAttribute("class")).not.toBe(
      container.querySelector('[data-testid="faixa-aterro"]')!.getAttribute("class")
    );
    const sem = render(<PerfilGrafico {...base} faixas={[]} />).container;
    expect(sem.querySelector('[data-testid="faixa-corte"]')).toBeNull();
  });
});

describe("PerfilGrafico: eixos, texto e movimento", () => {
  it("o rótulo do eixo vertical vem da prop", () => {
    const { container } = render(<PerfilGrafico {...base} rotuloCota="Cota (m), altitude elipsoidal" />);
    expect(container.querySelector("svg")!.textContent).toContain("Cota (m), altitude elipsoidal");
  });

  it("nenhum texto do desenho tem menos de 12 px", () => {
    const obras = [{ kmInicial: 2, kmFinal: 4, nome: "Ponte", tipo: "ponte", extensaoM: 120 }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} projeto={[projeto(1, 101)]} />);
    const menores: string[] = [];
    container.querySelectorAll("text, g[font-size]").forEach((el) => {
      const own = el.getAttribute("font-size") ?? el.closest("[font-size]")?.getAttribute("font-size");
      if (own === null || own === undefined || Number(own) < 12) menores.push(el.textContent ?? "");
    });
    expect(menores).toEqual([]);
  });

  it("o desenho acompanha a largura da escala (sem largura fixa)", () => {
    const larga = calcularEscala(
      { kmMin: 0, kmMax: 6, cotaMin: 100, cotaMax: 106 },
      { largura: 340, alturaPadrao: 300, alturaMin: 200, alturaMax: 700, margem: { esq: 64, dir: 16, topo: 12, base: 40 }, exagero10: false },
    );
    const { container } = render(<PerfilGrafico {...base} escala={larga} />);
    expect(container.querySelector("svg")!.getAttribute("viewBox")).toMatch(/^0 0 340 /);
  });

  it("sem transition-all e sem animação de entrada", () => {
    const { container } = render(<PerfilGrafico {...base} obras={[{ kmInicial: 2, kmFinal: 4, nome: "P", tipo: "ponte" }]} projeto={[projeto(1, 101)]} />);
    expect(container.innerHTML).not.toContain("transition-all");
    expect(container.innerHTML).not.toMatch(/animate-|<animate/);
  });

  it("o título acessível cita o intervalo", () => {
    render(<PerfilGrafico {...base} />);
    expect(screen.getByRole("group", { name: /perfil longitudinal.*km 0,000 a 6,000/i })).toBeTruthy();
  });
});

describe("PerfilGrafico: área contínua e rótulos", () => {
  it("a área do terreno é uma só sob ponte ou viaduto (sem vão branco); só a linha vai tracejada", () => {
    const o = [{ kmInicial: 2, kmFinal: 4, nome: "Ponte", tipo: "ponte", extensaoM: 200 }];
    const { container } = render(<PerfilGrafico {...base} obras={o} />);
    expect(container.querySelectorAll('[data-testid="area-terreno"] path')).toHaveLength(1);
    expect(container.querySelectorAll("polyline[data-sob-obra]")).toHaveLength(1);
  });

  it("rótulos de obras vizinhas não se sobrepõem: o ativo fica, o vizinho some", () => {
    const o = [
      { kmInicial: 2.0, kmFinal: 2.05, nome: "Viaduto Um", tipo: "viaduto", extensaoM: 17 },
      { kmInicial: 2.2, kmFinal: 2.25, nome: "Passarela Dois", tipo: "passarela", extensaoM: 3 },
    ];
    const { container } = render(<PerfilGrafico {...base} obras={o} />);
    fireEvent.mouseEnter(container.querySelector('[data-testid="barra-obra-0"]')!);
    const textos = container.querySelectorAll('[data-testid^="barra-obra-"] text');
    expect(textos).toHaveLength(1);
    expect(textos[0].textContent).toContain("Viaduto Um");
  });

  it("aterro usa chart-forest (visível)", () => {
    expect(ESTILO_FAIXA.aterro.cor).toBe("text-chart-forest");
  });
});
