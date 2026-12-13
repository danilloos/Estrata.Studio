import { describe, it, expect } from "vitest";
import { badgeStatusToAlertTone, buildHomeKpiCards, calcularTendencia, HOME_KPIS_ZERO } from "../schema";
import type { StatusBadgeStatus } from "@/components/ui/StatusBadge";

describe("badgeStatusToAlertTone", () => {
  it.each<[StatusBadgeStatus, "danger" | "warning"]>([
    ["bloqueado", "danger"],
    ["nao-conforme", "danger"],
    ["reprovado", "danger"],
    ["atencao", "warning"],
    ["pendente", "warning"],
    ["rascunho", "warning"],
    ["valido", "warning"],
  ])("%s → %s", (status, expected) => {
    expect(badgeStatusToAlertTone(status)).toBe(expected);
  });
});

describe("buildHomeKpiCards", () => {
  it("formata os 4 KPIs com unidade correta", () => {
    const cards = buildHomeKpiCards({ volumeCapMesT: 1234.5, rapMedioPct: 18.3, lotesBloqueados: 3, taxaNcPct: 2.1 });
    expect(cards).toHaveLength(4);
    expect(cards[0]).toMatchObject({ label: "Volume CAP no mês", unidade: "t" });
    expect(cards[0].value).toBe((1234.5).toLocaleString("pt-BR", { maximumFractionDigits: 1 }));
    expect(cards[1]).toMatchObject({ label: "% RAP médio na massa", unidade: "%" });
    expect(cards[2]).toMatchObject({ label: "Lotes bloqueados", value: 3, unidade: "ativos" });
    expect(cards[3]).toMatchObject({ label: "Taxa de não conformidade", unidade: "%" });
  });

  it("mostra '—' quando rapMedioPct/taxaNcPct são null (zero-safe)", () => {
    const cards = buildHomeKpiCards(HOME_KPIS_ZERO);
    expect(cards[1].value).toBe("—");
    expect(cards[3].value).toBe("—");
  });

  it("sem tendencia*, os cards saem sem `tendencia` (undefined, KpiCard não renderiza a linha)", () => {
    const cards = buildHomeKpiCards(HOME_KPIS_ZERO);
    expect(cards[0].tendencia).toBeUndefined();
    expect(cards[1].tendencia).toBeUndefined();
    expect(cards[3].tendencia).toBeUndefined();
  });

  it("'Lotes bloqueados' nunca recebe tendencia — é contagem ativa, não fluxo mensal (T-101)", () => {
    const cards = buildHomeKpiCards({
      ...HOME_KPIS_ZERO,
      tendenciaVolumeCap: { direcao: "up", delta: "+10%" },
    });
    expect(cards[2].label).toBe("Lotes bloqueados");
    expect(cards[2].tendencia).toBeUndefined();
  });

  it("T-101: taxa de NC subindo (direcao=up) vira tendencia NEGATIVA (positiva=false) — inverte a semântica padrão", () => {
    const cards = buildHomeKpiCards({
      ...HOME_KPIS_ZERO,
      taxaNcPct: 8,
      tendenciaNc: { direcao: "up", delta: "+30%" },
    });
    expect(cards[3].tendencia).toMatchObject({ direcao: "up", positiva: false });
  });

  it("T-101: taxa de NC caindo (direcao=down) vira tendencia POSITIVA (positiva=true)", () => {
    const cards = buildHomeKpiCards({
      ...HOME_KPIS_ZERO,
      taxaNcPct: 2,
      tendenciaNc: { direcao: "down", delta: "-30%" },
    });
    expect(cards[3].tendencia).toMatchObject({ direcao: "down", positiva: true });
  });

  it("T-101: volume/RAP mantêm a semântica padrão do KpiCard (não invertem)", () => {
    const cards = buildHomeKpiCards({
      ...HOME_KPIS_ZERO,
      tendenciaVolumeCap: { direcao: "up", delta: "+10%" },
      tendenciaRap: { direcao: "down", delta: "-5%" },
    });
    // Sem `positiva` explícito aqui — KpiCard resolve o default (up→true/down→false).
    expect(cards[0].tendencia).toEqual({ direcao: "up", delta: "+10%" });
    expect(cards[1].tendencia).toEqual({ direcao: "down", delta: "-5%" });
  });
});

describe("calcularTendencia", () => {
  it("atual > anterior → direcao up, delta com sinal +", () => {
    expect(calcularTendencia(150, 100)).toEqual({ direcao: "up", delta: "+50%" });
  });

  it("atual < anterior → direcao down, delta com sinal -", () => {
    expect(calcularTendencia(50, 100)).toEqual({ direcao: "down", delta: "-50%" });
  });

  it("variação dentro do limiar de ruído (±0.5%) → flat", () => {
    expect(calcularTendencia(100.3, 100)).toMatchObject({ direcao: "flat" });
    expect(calcularTendencia(100, 100)).toEqual({ direcao: "flat", delta: "0%" });
  });

  it("atual ou anterior null → undefined (sem dado suficiente)", () => {
    expect(calcularTendencia(null, 100)).toBeUndefined();
    expect(calcularTendencia(100, null)).toBeUndefined();
    expect(calcularTendencia(null, null)).toBeUndefined();
  });

  it("anterior=0 e atual=0 → flat explícito (não é 'sem dado', é 'não mudou')", () => {
    expect(calcularTendencia(0, 0)).toEqual({ direcao: "flat", delta: "0%" });
  });

  it("anterior=0 e atual≠0 → undefined (variação de base zero não tem % com significado)", () => {
    expect(calcularTendencia(50, 0)).toBeUndefined();
    expect(calcularTendencia(-10, 0)).toBeUndefined();
  });

  it("anterior negativo — usa valor absoluto no denominador (não inverte o sinal do delta)", () => {
    // De -100 pra -50 é uma MELHORA (menos negativo) — delta deve ser positivo.
    expect(calcularTendencia(-50, -100)).toEqual({ direcao: "up", delta: "+50%" });
  });
});
