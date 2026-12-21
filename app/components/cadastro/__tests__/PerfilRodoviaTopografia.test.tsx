import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { DadosTrecho, TrechoSnv } from "@/lib/cadastro/greide/schema";

vi.mock("@/lib/cadastro/greide/actions", () => ({
  carregarTrechoAction: vi.fn(async () => ({ ok: false, error: "x" })),
  gravarGreideAction: vi.fn(),
  removerPontoGreideAction: vi.fn(),
}));

import { PerfilRodovia } from "../PerfilRodovia";

const EIXO = "44444444-4444-4444-4444-444444444444";
const TRECHOS: TrechoSnv[] = [{ trecho_snv: "999BBA0010", km_snv_ini: 20, km_snv_fim: 20.4 }];

// 50 pontos de topografia por km: 20 pontos em 0,4 km
const TOPO = Array.from({ length: 20 }, (_, i) => ({ km: 20 + i * 0.02, cota: 100 + i * 0.1 }));

const BASE: DadosTrecho = {
  trecho: "999BBA0010",
  terreno: [
    { km: 20, cota: 100 },
    { km: 20.2, cota: 102 },
    { km: 20.4, cota: 101 },
  ],
  greide: { PLANEJADO: [], EXECUTADO: [] },
};

function montar(dados: DadosTrecho) {
  return render(
    <PerfilRodovia eixoId={EIXO} eixoCodigo="BR999BA-PS" trechos={TRECHOS} indiceInicial={0} inicial={dados} podeEditar={false} />
  );
}

const marcos = () => screen.getByRole("checkbox", { name: "Relevo estimado (marcos)" });
const topo = () => screen.getByRole("checkbox", { name: "Terreno primitivo" });

describe("PerfilRodovia: terreno de duas fontes", () => {
  beforeEach(() => {});

  it("com topografia: abre só com o terreno primitivo; o relevo estimado começa desligado", () => {
    montar({ ...BASE, topografia: TOPO, topografiaDesatualizados: 0 });
    expect(marcos()).not.toBeChecked();
    expect(topo()).toBeChecked();
    expect(screen.queryByTestId("serie-terreno")).toBeNull();
    expect(screen.getByTestId("serie-topografia")).toBeInTheDocument();
  });

  it("ligar o relevo estimado mostra as duas; desligar uma esconde só ela", () => {
    montar({ ...BASE, topografia: TOPO, topografiaDesatualizados: 0 });
    fireEvent.click(marcos());
    expect(screen.getByTestId("serie-terreno")).toBeInTheDocument();
    expect(screen.getByTestId("serie-topografia")).toBeInTheDocument();
    fireEvent.click(topo());
    expect(screen.queryByTestId("serie-topografia")).toBeNull();
    expect(screen.getByTestId("serie-terreno")).toBeInTheDocument();
    fireEvent.click(topo());
    fireEvent.click(marcos());
    expect(screen.queryByTestId("serie-terreno")).toBeNull();
    expect(screen.getByTestId("serie-topografia")).toBeInTheDocument();
  });

  it("as duas linhas se distinguem por traço, não só por cor", () => {
    montar({ ...BASE, topografia: TOPO, topografiaDesatualizados: 0 });
    const traco = (id: string) => screen.getByTestId(id).getAttribute("stroke-dasharray") ?? "solido";
    expect(traco("legenda-traco-terreno-marcos")).not.toBe(traco("legenda-traco-terreno-topografia"));
  });

  it("o relevo estimado tem traço próprio (tracejado), diferente do terreno primitivo e dos cenários do greide", () => {
    montar({ ...BASE, topografia: TOPO, topografiaDesatualizados: 0, greide: { PLANEJADO: [{ km: 20, cota: 100, comp_curva_m: 0, rampa_entrada_pct: null, rampa_saida_pct: null, km_pcv: null, km_ptv: null, tipo_curva: null, valor_k: null }], EXECUTADO: [] } });
    const tracos = ["legenda-traco-terreno-marcos", "legenda-traco-terreno-topografia", "legenda-traco-PLANEJADO"].map((id) =>
      screen.getByTestId(id).getAttribute("stroke-dasharray")
    );
    expect(tracos[0]).toBeTruthy();
    expect(new Set(tracos).size).toBe(3);
    fireEvent.click(marcos());
    expect(screen.getByTestId("serie-terreno").getAttribute("stroke-dasharray")).toBe(tracos[0]);
  });

  it("as caixas são controles nativos focáveis, com alvo de toque de 44 px", () => {
    montar({ ...BASE, topografia: TOPO, topografiaDesatualizados: 0 });
    for (const c of [marcos(), topo()]) {
      expect(c).toHaveAttribute("type", "checkbox");
      expect(c).not.toHaveAttribute("tabindex", "-1");
      c.focus();
      expect(c).toHaveFocus();
      expect(c.closest("label")?.className).toMatch(/min-h-\[44px\]/);
    }
  });

  it("a topografia não cria elemento focável por ponto", () => {
    montar({ ...BASE, topografia: TOPO, topografiaDesatualizados: 0 });
    const serie = screen.getByTestId("serie-topografia");
    expect(serie.querySelectorAll('[tabindex], [role="button"], button, a')).toHaveLength(0);
    // g3: o botão "Baixar topografia do trecho (CSV)" passou a existir de propósito; o que não pode existir é botão por ponto.
    expect(screen.queryAllByRole("button", { name: /^(?!Baixar).*topografia/i })).toHaveLength(0);
  });

  it("pontos aguardando recálculo: aviso curto, mesmo sem nenhum ponto válido", () => {
    montar({ ...BASE, topografia: [], topografiaDesatualizados: 3 });
    expect(screen.getByTestId("aviso-topografia-desatualizada")).toHaveTextContent("3 pontos de topografia aguardam recálculo");
  });

  it("um ponto só: singular", () => {
    montar({ ...BASE, topografia: TOPO, topografiaDesatualizados: 1 });
    expect(screen.getByTestId("aviso-topografia-desatualizada")).toHaveTextContent("1 ponto de topografia aguarda recálculo");
  });

  it("nenhum aguardando: sem aviso", () => {
    montar({ ...BASE, topografia: TOPO, topografiaDesatualizados: 0 });
    expect(screen.queryByTestId("aviso-topografia-desatualizada")).toBeNull();
  });
});

describe("PerfilRodovia: sem topografia a tela fica como era", () => {
  it("sem o campo ou com lista vazia: nenhuma caixa de topografia, nenhuma série, nenhum aviso", () => {
    for (const extra of [{}, { topografia: [], topografiaDesatualizados: 0 }]) {
      const { unmount } = montar({ ...BASE, ...extra });
      expect(screen.queryByRole("checkbox", { name: /terreno \(/i })).toBeNull();
      expect(screen.queryByTestId("serie-topografia")).toBeNull();
      expect(screen.queryByTestId("aviso-topografia-desatualizada")).toBeNull();
      expect(screen.getByTestId("serie-terreno")).toBeInTheDocument();
      expect(screen.getByText("Relevo estimado (marcos)")).toBeInTheDocument();
      expect(screen.queryByText("Terreno primitivo")).toBeNull();
      unmount();
    }
  });
});
