import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ListaPontos, type ListaPontosProps } from "../ListaPontos";
import type { PontoMaterial } from "@/lib/domain/obra/pontos";

const ponto = (over: Partial<PontoMaterial> & { id: string }): PontoMaterial => ({
  camada: "furos", titulo: "SP-01", codigo: null, detalhe: null, rodovia: null, km: null, coord: [-39, -9],
  projeto_id: "p1", obra_id: null, furo_tipo: null, furo_status: null, furo_origem: null,
  jazida_status: null, jazida_conf: null, ...over,
});
const PONTOS = [
  ponto({ id: "u1", camada: "usinas", titulo: "Usina X", obra_id: "o9" }),
  ponto({ id: "s1", titulo: "SP-01", rodovia: "BR-116/BA", km: 120.5 }),
  ponto({ id: "s2", titulo: "SP-02", coord: null }),
  ponto({ id: "j1", camada: "jazidas", titulo: "Jazida A" }),
];

function base(p: Partial<ListaPontosProps> = {}): ListaPontosProps {
  return {
    pontos: PONTOS, total: 10, estado: "pronto", destacado: null, onDestacar: vi.fn(),
    obraAtiva: { id: "o1", projeto_id: "p1" }, onAbrir: vi.fn(), onLimpar: vi.fn(), onRecarregar: vi.fn(),
    onVerObras: vi.fn(), ...p,
  };
}
const item = (titulo: string) => screen.getByText(titulo).closest("li") as HTMLElement;

describe("ListaPontos (T-212)", () => {
  it("cabeçalho e grupos na ordem das camadas, com contagem", () => {
    render(<ListaPontos {...base()} />);
    expect(screen.getByRole("heading", { name: "4 de 10 pontos" })).toBeInTheDocument();
    const grupos = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(grupos).toEqual(["Furos de sondagem (2)", "Jazidas (1)", "Usinas de asfalto (1)"]);
  });
  it("foco de teclado no item destaca o ponto no mapa", () => {
    const p = base();
    render(<ListaPontos {...p} />);
    fireEvent.focus(item("Jazida A"));
    expect(p.onDestacar).toHaveBeenCalledWith("j1");
    fireEvent.blur(item("Jazida A"));
    expect(p.onDestacar).toHaveBeenLastCalledWith(null);
  });
  it("mostra rodovia/km e 'sem localização'", () => {
    render(<ListaPontos {...base()} />);
    expect(item("SP-02")).toHaveTextContent("sem localização");
    expect(item("SP-01")).toHaveTextContent("BR-116/BA · km 120");
  });
  it("ação por ramo: link para furo da concessão ativa; usina entra na obra", () => {
    const p = base();
    render(<ListaPontos {...p} />);
    expect(within(item("SP-01")).getByRole("link", { name: "Abrir sondagem" })).toHaveAttribute("href", "/sondagens/s1");
    fireEvent.click(within(item("Usina X")).getByRole("button", { name: "Entrar na obra e abrir" }));
    expect(p.onAbrir).toHaveBeenCalledWith({ tipo: "entrar", obraId: "o9", href: "/usinas/u1" });
  });
  it("T-281: furo abre a sondagem sem obra ativa, sem a frase 'Escolha uma obra'", () => {
    render(<ListaPontos {...base({ obraAtiva: null })} />);
    const li = item("SP-01");
    expect(within(li).getByRole("link", { name: "Abrir sondagem" })).toHaveAttribute("href", "/sondagens/s1");
    expect(li).not.toHaveTextContent("Escolha uma obra");
  });
  it("sem obra ativa, jazida pede escolher obra", () => {
    render(<ListaPontos {...base({ obraAtiva: null })} />);
    expect(within(item("Jazida A")).getByText("Escolha uma obra para abrir")).toBeInTheDocument();
  });
  it("carregando marca aria-busy", () => {
    render(<ListaPontos {...base({ pontos: [], estado: "carregando" })} />);
    expect(screen.getByRole("region", { name: "Pontos" })).toHaveAttribute("aria-busy", "true");
  });
  it("erro mostra alerta e tentar de novo", () => {
    const p = base({ pontos: [], estado: "erro" });
    render(<ListaPontos {...p} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar os pontos.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(p.onRecarregar).toHaveBeenCalled();
  });
  it("vazio oferece limpar filtros", () => {
    const p = base({ pontos: [] });
    render(<ListaPontos {...p} />);
    expect(screen.getByText("Nenhum ponto com esses filtros")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(p.onLimpar).toHaveBeenCalled();
  });
});
