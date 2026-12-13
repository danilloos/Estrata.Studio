import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import type { ResumoFuro } from "@/lib/sondagem/schema";

const h = vi.hoisted(() => ({
  estado: "ok" as "ocioso" | "carregando" | "ok" | "erro",
  resumo: null as unknown,
  tentarDeNovo: vi.fn(),
  chamadas: [] as { id: string | null; imediato: boolean }[],
}));

vi.mock("../useResumoFuro", () => ({
  useResumoFuro: (id: string | null, o: { imediato: boolean }) => {
    h.chamadas.push({ id, imediato: o.imediato });
    return { estado: h.estado, resumo: h.resumo, tentarDeNovo: h.tentarDeNovo };
  },
}));
vi.mock("../PerfilIndividual", () => ({
  PerfilIndividual: (p: { compacto?: boolean; pxPorMetro?: number; rotuloAcessivel?: string; larguraPx?: number }) => (
    <svg role="img" aria-label={p.rotuloAcessivel} data-compacto={String(p.compacto)} data-px={p.pxPorMetro} data-largura={p.larguraPx} />
  ),
}));

import { CartaoFuro } from "../CartaoFuro";

function resumo(over: Partial<ResumoFuro> = {}): ResumoFuro {
  return {
    codigo: "SP-01",
    tipo: "spt",
    rodovia: "BR-116/BA",
    km: 56.3,
    profundidadeM: 12.45,
    data: "2026-03-10",
    executora: "GEOBAHIA",
    nCamadas: 4,
    na: { profM: 2.3, naoEncontrado: false },
    cbr: { estado: "ok", valor: 18, unidade: "%", data: "2026-03-12", camada: "c1" },
    detalhe: { camadas: [] } as unknown as ResumoFuro["detalhe"],
    unidades: [],
    ...over,
  };
}

beforeEach(() => {
  h.estado = "ok";
  h.resumo = resumo();
  h.tentarDeNovo.mockReset();
  h.chamadas = [];
});

describe("CartaoFuro", () => {
  it("mostra cabeçalho e a lista de dados do furo", () => {
    render(<CartaoFuro id="a" fixado={false} />);
    expect(screen.getByText("SP-01")).toBeInTheDocument();
    expect(screen.getByText("SPT (percussão)")).toBeInTheDocument();
    const dado = (nome: string) => {
      const dt = screen.getByText(nome, { selector: "dt" });
      return dt.nextElementSibling as HTMLElement;
    };
    expect(dado("Rodovia · km")).toHaveTextContent("BR-116/BA · 56+300");
    expect(dado("Profundidade")).toHaveTextContent("12,45 m");
    expect(dado("Data")).toHaveTextContent("10/03/2026");
    expect(dado("Executora")).toHaveTextContent("GEOBAHIA");
    expect(dado("Camadas")).toHaveTextContent("4");
    expect(dado("Nível d'água")).toHaveTextContent("2,30 m");
    expect(dado("CBR do subleito")).toHaveTextContent("18,0 % (ensaio de 12/03/2026)");
  });

  it("valores vazios viram traço e o nível d'água diz o que houve", () => {
    h.resumo = resumo({ data: null, executora: null, km: null, rodovia: null, na: null, cbr: { estado: "sem_ensaio" } });
    const { rerender } = render(<CartaoFuro id="a" fixado={false} />);
    const dado = (nome: string) => (screen.getByText(nome, { selector: "dt" }).nextElementSibling as HTMLElement).textContent;
    expect(dado("Data")).toBe("—");
    expect(dado("Executora")).toBe("—");
    expect(dado("Rodovia · km")).toBe("Fora da malha");
    expect(dado("Nível d'água")).toBe("sem leitura");
    expect(dado("CBR do subleito")).toBe("sem ensaio");

    h.resumo = resumo({ na: { profM: null, naoEncontrado: true }, cbr: { estado: "sem_subleito" } });
    rerender(<CartaoFuro id="a" fixado={false} />);
    expect(dado("Nível d'água")).toBe("não encontrado");
    expect(dado("CBR do subleito")).toBe("camada de subleito não marcada");
  });

  it("perfil compacto com escala própria e texto alternativo", () => {
    render(<CartaoFuro id="a" fixado={false} />);
    const perfil = screen.getByRole("img", { name: "Perfil do furo SP-01: 4 camadas até 12,45 m" });
    expect(perfil).toHaveAttribute("data-compacto", "true");
    expect(perfil).toHaveAttribute("data-px", String(240 / 12.45));
    expect(perfil).toHaveAttribute("data-largura", "240");
  });

  it("'Abrir sondagem' é link de verdade para o detalhe, com alvo de 44 px", () => {
    render(<CartaoFuro id="a b" fixado={false} />);
    const link = screen.getByRole("link", { name: "Abrir sondagem" });
    expect(link).toHaveAttribute("href", "/sondagens/a%20b");
    expect(link.className).toContain("min-h-[44px]");
  });

  it("os botões ficam presos ao pé do balão rolável: 'Fechar' sempre alcançável, com 44 px", () => {
    render(<CartaoFuro id="a" fixado onFechar={vi.fn()} />);
    const fechar = screen.getByRole("button", { name: "Fechar" });
    expect(fechar.className).toContain("min-h-[44px]");
    expect(fechar.parentElement!.className).toContain("sticky");
    expect(fechar.parentElement!.className).toContain("bottom-0");
  });

  it("'Fechar' só aparece quando fixado e chama onFechar", () => {
    const onFechar = vi.fn();
    const { rerender } = render(<CartaoFuro id="a" fixado={false} onFechar={onFechar} />);
    expect(screen.queryByRole("button", { name: "Fechar" })).toBeNull();
    rerender(<CartaoFuro id="a" fixado onFechar={onFechar} />);
    const fechar = screen.getByRole("button", { name: "Fechar" });
    expect(fechar.className).toContain("min-h-[44px]");
    fireEvent.click(fechar);
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("fixado lê na hora; hover espera", () => {
    const { rerender } = render(<CartaoFuro id="a" fixado={false} />);
    expect(h.chamadas.at(-1)).toEqual({ id: "a", imediato: false });
    rerender(<CartaoFuro id="a" fixado />);
    expect(h.chamadas.at(-1)).toEqual({ id: "a", imediato: true });
  });

  it("carregando: cabeçalho da prévia aparece na hora e o resto é esqueleto sem animação em movimento reduzido", () => {
    h.estado = "carregando";
    h.resumo = null;
    const { container } = render(
      <CartaoFuro id="a" fixado={false} previa={{ codigo: "SP-09", tipo: "trado" }} />
    );
    expect(screen.getByText("SP-09")).toBeInTheDocument();
    expect(screen.getByText("Trado")).toBeInTheDocument();
    const esqueletos = container.querySelectorAll("[data-skeleton]");
    expect(esqueletos.length).toBeGreaterThan(0);
    expect(esqueletos[0].className).toContain("motion-reduce:animate-none");
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByRole("link", { name: "Abrir sondagem" })).toHaveAttribute("href", "/sondagens/a");
  });

  it("erro: mensagem e 'Tentar de novo' chama a leitura outra vez", () => {
    h.estado = "erro";
    h.resumo = null;
    render(<CartaoFuro id="a" fixado={false} />);
    expect(screen.getByText("Não foi possível carregar o perfil.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(h.tentarDeNovo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Abrir sondagem" })).toBeInTheDocument();
  });

  it("rodapé opcional aparece", () => {
    render(<CartaoFuro id="a" fixado={false} rodape={<p>Shift+clique seleciona para o perfil.</p>} />);
    expect(screen.getByText("Shift+clique seleciona para o perfil.")).toBeInTheDocument();
  });

  it("perfil rola por dentro, com altura máxima de 260 px", () => {
    render(<CartaoFuro id="a" fixado={false} />);
    const rolagem = screen.getByRole("img").parentElement as HTMLElement;
    expect(rolagem.className).toContain("max-h-[260px]");
    expect(rolagem.className).toContain("overflow-y-auto");
    expect(within(rolagem).getByRole("img")).toBeInTheDocument();
  });
});
