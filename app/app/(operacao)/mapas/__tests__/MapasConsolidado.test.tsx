import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("maplibre-gl", () => ({
  default: {
    Map: class {},
    Marker: class {},
    NavigationControl: class {},
  },
}));

import { MapasConsolidado, corNc, normalizarEstoque, raioPorValor } from "../MapasConsolidado";
import { CHART_COLORS } from "@/lib/theme/chart-colors";

describe("corNc", () => {
  it("null → cinza (sem fichas avaliadas)", () => {
    expect(corNc(null)).toBe(CHART_COLORS.mist);
  });

  it("<5% → ok", () => {
    expect(corNc(2)).toBe(CHART_COLORS.okDot);
  });

  it("entre 5% e 15% → atenção", () => {
    expect(corNc(10)).toBe(CHART_COLORS.warnDot);
  });

  it(">15% → bloqueado", () => {
    expect(corNc(20)).toBe(CHART_COLORS.blockDot);
  });
});

describe("raioPorValor", () => {
  it("max=0 → raio fixo (evita divisão por zero)", () => {
    expect(raioPorValor(0, 0)).toBe(10);
  });

  it("valor=max → raio máximo (22px)", () => {
    expect(raioPorValor(100, 100)).toBe(22);
  });

  it("valor=0 → raio mínimo (8px)", () => {
    expect(raioPorValor(0, 100)).toBe(8);
  });

  it("escala por raiz quadrada — meio do domínio não é meio do raio", () => {
    // sqrt(50/100) ≈ 0.707 → 8 + 0.707*14 ≈ 17.9 → 18
    expect(raioPorValor(50, 100)).toBe(18);
  });
});

describe("camada de ligante", () => {
  it("todas as usinas têm o mesmo tamanho; o rótulo diz a situação da conta", () => {
    const base = { latitude: -1, longitude: -2, saldoRapT: 0, saldoRapEstimado: false };
    const pontos = normalizarEstoque([
      { ...base, usinaId: "u1", nome: "Usina A", ligante: "saldo_baixo" },
      { ...base, usinaId: "u2", nome: "Usina B", ligante: "sem_conta" },
      { ...base, usinaId: "u3", nome: "Usina C", ligante: "em_dia", latitude: null },
    ]);
    expect(pontos.map((p) => p.label)).toEqual(["Usina A: Saldo baixo", "Usina B: Sem conta"]);
    expect(new Set(pontos.map((p) => p.valor)).size).toBe(1);
  });
});

describe("MapasConsolidado", () => {
  it("sem NEXT_PUBLIC_MAPTILER_KEY, mostra fallback", () => {
    render(
      <MapasConsolidado obraNc={null} producao={[]} estoque={[]} fresagem={[]} />
    );
    expect(screen.getByTestId("mapas-fallback")).toBeInTheDocument();
    expect(screen.getByText(/Mapa indisponível/)).toBeInTheDocument();
  });
});
