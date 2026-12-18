import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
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
  greide: { EXISTENTE: [], PLANEJADO: [], EXECUTADO: [] },
  visiveis: { EXISTENTE: true, PLANEJADO: true, EXECUTADO: true },
  ativo: null,
  onAtivar: () => {},
};

describe("PerfilGrafico com obra de arte", () => {
  it("sem a prop de obras: uma polilinha só e nenhuma barra", () => {
    const { container } = render(<PerfilGrafico {...base} />);
    expect(container.querySelectorAll('[data-testid="serie-terreno"] polyline')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid^="barra-obra-"]')).toHaveLength(0);
  });

  it("com uma obra: linha em duas partes e barra com o nome", () => {
    const obras = [{ kmInicial: 2.5, kmFinal: 3.5, nome: "Ponte do Rio Exemplo", tipo: "ponte" }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(container.querySelectorAll('[data-testid="serie-terreno"] polyline')).toHaveLength(2);
    const barra = container.querySelector('[data-testid="barra-obra-0"]');
    expect(barra).not.toBeNull();
    expect(barra!.querySelector("title")!.textContent).toContain("Ponte do Rio Exemplo");
    expect(screen.getByText("Ponte do Rio Exemplo")).toBeTruthy();
  });

  it("obra estreita: só a barra, o nome fica no title", () => {
    const obras = [{ kmInicial: 2.95, kmFinal: 3.0, nome: "Ponte do Rio Exemplo", tipo: "ponte" }];
    const { container } = render(<PerfilGrafico {...base} obras={obras} />);
    expect(container.querySelector('[data-testid="barra-obra-0"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="barra-obra-0"] text')).toBeNull();
    expect(container.querySelector('[data-testid="barra-obra-0"] title')!.textContent).toContain("Ponte do Rio Exemplo");
  });
});
