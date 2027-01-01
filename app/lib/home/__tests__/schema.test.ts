import { describe, it, expect } from "vitest";
import { atalhosDaHome, badgeStatusToAlertTone, buildHomeKpiCards, calcularTendencia, HOME_KPIS_ZERO, textoPopupNc } from "../schema";
import type { StatusBadgeStatus } from "@/components/ui/StatusBadge";

describe("atalhosDaHome", () => {
  const hrefs = (r: boolean, l: boolean, e = true) => atalhosDaHome(r, l, e).map((s) => s.href);

  it("quem vê relatórios e abre /lotes recebe os quatro", () => {
    expect(hrefs(true, true)).toEqual(["/nfe", "/lotes", "/rap", "/qualidade"]);
  });
  it("sem relatórios (campo): só o que o menu dele tem; NF-e, RAP e indicadores saem", () => {
    expect(hrefs(false, true)).toEqual(["/lotes"]);
  });
  it("só consulta (visualizador): fica só o atalho de indicadores; os outros abrem cadastro", () => {
    expect(hrefs(true, true, false)).toEqual(["/qualidade"]);
  });
  it("fiscal da usina não escreve na obra, mas abre lote: o atalho fica", () => {
    expect(hrefs(false, true, false)).toEqual(["/lotes"]);
  });
  it("sem acesso a /lotes: sem 'Novo lote'", () => {
    expect(hrefs(false, false)).toEqual([]);
  });
});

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

  it("campo: sem acesso a relatórios (semTaxaNc), o cartão de taxa de NC não existe, nem com os extras", () => {
    const kpis = { ...HOME_KPIS_ZERO, semTaxaNc: true as const };
    const extras = { trechosMonitorados: 1, alertasAtivos: 2, tarefasAtivas: 3 };
    for (const cards of [buildHomeKpiCards(kpis), buildHomeKpiCards(kpis, extras)]) {
      expect(cards.map((c) => c.label)).not.toContain("Taxa de não conformidade");
      expect(cards.slice(0, 3).map((c) => c.label)).toEqual(["Volume CAP no mês", "% RAP médio na massa", "Lotes bloqueados"]);
    }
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

describe("textoPopupNc (balão do marcador da obra)", () => {
  const base = { obraId: "o1", nome: "Obra Exemplo", latitude: 1, longitude: 2 };

  it("com taxa: mostra a taxa; sem fichas avaliadas: avisa", () => {
    expect(textoPopupNc({ ...base, taxaNcPct: 12.34 })).toBe("12.3% de não conformidade");
    expect(textoPopupNc({ ...base, taxaNcPct: null })).toBe("Sem fichas avaliadas");
  });

  it("campo: sem acesso a relatórios (semTaxa) não há texto nenhum, nem 'Sem fichas avaliadas'", () => {
    expect(textoPopupNc({ ...base, taxaNcPct: null, semTaxa: true })).toBeNull();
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
