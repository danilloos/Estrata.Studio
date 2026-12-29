import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { DadosIntervalo, PontoProjetoIntervalo, PontoTerrenoIntervalo } from "@/lib/domain/cadastro/perfil_intervalo";

vi.mock("@/lib/cadastro/greide/actions", () => ({
  carregarTrechoAction: vi.fn(),
  gravarGreideAction: vi.fn(),
  removerPontoGreideAction: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { PerfilRodovia } from "../PerfilRodovia";

const EIXO = "44444444-4444-4444-4444-444444444444";

// 50 pontos de topografia por km: 20 pontos em 0,4 km
const TOPO: PontoTerrenoIntervalo[] = Array.from({ length: 20 }, (_, i) => ({
  km: 20 + i * 0.02,
  cota: 100 + i * 0.1,
  trecho: "999BBA0010",
  kmSnv: 10 + i * 0.02,
}));

const PROJ: PontoProjetoIntervalo[] = [
  { km: 20, cota: 100, trecho: "999BBA0010", kmSnv: 10, comp_curva_m: 0, rampa_entrada_pct: null, rampa_saida_pct: null },
  { km: 20.38, cota: 101, trecho: "999BBA0010", kmSnv: 10.38, comp_curva_m: 0, rampa_entrada_pct: null, rampa_saida_pct: null },
];

const BASE: DadosIntervalo = {
  de: 20,
  ate: 20.4,
  trechos: [{ trecho: "999BBA0010", kmSnvIni: 10, kmSnvFim: 10.4 }],
  terreno: TOPO,
  projeto: [],
  obras: [],
  marcosFora: [],
  terrenoDesatualizados: 0,
  datums: [],
};

function montar(p: Partial<DadosIntervalo> = {}) {
  return render(<PerfilRodovia eixoId={EIXO} intervalo={{ ...BASE, ...p }} podeEditar={false} estrutura={{ ok: true, dados: { grupos: [], codigos: {}, semFuncao: [], semEstado: [] } }} />);
}

describe("PerfilRodovia: terreno primitivo como base", () => {
  it("abre com o terreno primitivo, sem caixa para desligar e sem relevo estimado", () => {
    montar();
    expect(screen.getByTestId("serie-topografia")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(/relevo estimado/i)).toBeNull();
  });

  it("terreno, projeto e obra se distinguem por traço, não só por cor", () => {
    montar({ projeto: PROJ });
    const terreno = screen.getByTestId("legenda-traco-terreno").getAttribute("stroke-dasharray") ?? "solido";
    const projeto = screen.getByTestId("legenda-traco-projeto").getAttribute("stroke-dasharray") ?? "solido";
    expect(terreno).toBe("solido");
    expect(projeto).not.toBe(terreno);
  });

  it("a topografia não cria elemento focável por ponto", () => {
    montar();
    const serie = screen.getByTestId("serie-topografia");
    expect(serie.querySelectorAll('[tabindex], [role="button"], button, a')).toHaveLength(0);
    // o botão "Baixar topografia do trecho (CSV)" existe de propósito; o que não pode existir é botão por ponto.
    expect(screen.queryAllByRole("button", { name: /^(?!Baixar).*topografia/i })).toHaveLength(0);
  });

  it("pontos aguardando recálculo: aviso curto, mesmo sem nenhum ponto válido", () => {
    montar({ terreno: [], terrenoDesatualizados: 3 });
    expect(screen.getByTestId("aviso-topografia-desatualizada")).toHaveTextContent("3 pontos de topografia aguardam recálculo");
    expect(screen.queryByTestId("serie-topografia")).toBeNull();
  });
});
