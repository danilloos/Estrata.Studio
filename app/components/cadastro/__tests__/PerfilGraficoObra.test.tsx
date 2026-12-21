import { describe, it, expect } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { PerfilGrafico, LARGURA_SVG } from "../PerfilGrafico";
import { calcularEscala } from "@/lib/domain/cadastro/perfil_desenho";

const escala = calcularEscala(
  { kmMin: 0, kmMax: 6, cotaMin: 100, cotaMax: 106 },
  {
    largura: LARGURA_SVG,
    alturaPadrao: 300,
    alturaMin: 200,
    alturaMax: 700,
    margem: { esq: 56, dir: 16, topo: 12, base: 40 },
    exagero10: false,
  },
);
// passo de 0,1 km: menor que o limite do banco, então a linha só quebra por causa da obra
const terreno = Array.from({ length: 61 }, (_, i) => ({ km: i / 10, cota: 100 + i / 10 }));
const base = {
  trecho: "XX000",
  escala,
  terreno,
  greide: { PLANEJADO: [], EXECUTADO: [] },
  visiveis: { PLANEJADO: true, EXECUTADO: true },
  ativo: null,
  onAtivar: () => {},
};

describe("PerfilGrafico com obra de arte", () => {
  it("sem a prop de obras: uma polilinha só e nenhuma barra", () => {
    const { container } = render(<PerfilGrafico {...base} />);
    expect(container.querySelectorAll('[data-testid="serie-terreno"] polyline')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid^="barra-obra-"]')).toHaveLength(0);
  });

  it("com uma obra: linha em duas partes e, acima da barra, o nome e a extensão", () => {
    const obras = [{ kmInicial: 2, kmFinal: 4, nome: "Ponte do Rio Claro", tipo: "ponte", extensaoM: 120 }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(container.querySelectorAll('[data-testid="serie-terreno"] polyline')).toHaveLength(2);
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
    expect(container.querySelectorAll('[data-testid="serie-terreno"] polyline')).toHaveLength(1);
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
    const { container } = render(<PerfilGrafico {...base} terreno={comPontoPerto} obras={obras} />);
    // km 0 a 2,4 são 25 pontos; o de 2,492 ficaria como 26º sem a folga
    const primeira = container.querySelectorAll('[data-testid="serie-terreno"] polyline')[0].getAttribute("points")!.trim().split(" ");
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
});

describe("PerfilGrafico: terreno primitivo sob a obra", () => {
  const obras = [{ kmInicial: 2, kmFinal: 4, nome: "Ponte teste", tipo: "ponte", extensaoM: 200 }];

  it("a topografia não é cortada: o trecho sob a ponte vai tracejado, o resto como antes", () => {
    const { container } = render(<PerfilGrafico {...base} topografia={terreno} obras={obras} />);
    const sob = container.querySelectorAll('[data-testid="serie-topografia"] polyline[data-sob-obra]');
    expect(sob).toHaveLength(1);
    expect(sob[0].getAttribute("stroke-dasharray")).toBeTruthy();
    expect(sob[0].getAttribute("stroke-dasharray")).not.toBe("10 3 2 3");
    expect(container.querySelectorAll('[data-testid="serie-topografia"] polyline:not([data-sob-obra])')).toHaveLength(2);
  });

  it("o relevo estimado (marcos) continua cortado sob a ponte", () => {
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(container.querySelectorAll('[data-testid="serie-terreno"] polyline')).toHaveLength(2);
    expect(container.querySelectorAll("polyline[data-sob-obra]")).toHaveLength(0);
  });

  it("passarela: a topografia segue inteira, sem trecho tracejado", () => {
    const o = [{ kmInicial: 2, kmFinal: 4, nome: "Passarela teste", tipo: "passarela", extensaoM: 200 }];
    const { container } = render(<PerfilGrafico {...base} topografia={terreno} obras={o} />);
    expect(container.querySelectorAll('[data-testid="serie-topografia"] polyline')).toHaveLength(1);
    expect(container.querySelectorAll("polyline[data-sob-obra]")).toHaveLength(0);
  });
});
