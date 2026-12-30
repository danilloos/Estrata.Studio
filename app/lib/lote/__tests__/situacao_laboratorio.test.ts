import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Situação do laboratório do lote para quem não vê relatórios (item 2 do campo).
 * Reusa a regra da média do lote (`criterioMediaLote`); a leitura das fichas é a única parte privilegiada
 * (conexão do dono, travada na obra) e só sai a palavra, nunca a ficha nem o número.
 */
const m = vi.hoisted(() => ({ listFichas: vi.fn(), getLimite: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("../detalhe/queries", () => ({ listFichasMediaDoLote: (...a: unknown[]) => m.listFichas(...a) }));
vi.mock("@/lib/limite_aceite/queries", () => ({ getLimiteEfetivo: (...a: unknown[]) => m.getLimite(...a) }));

import { situacaoLaboratorioLote } from "../detalhe/media";

const f = (i: number, desvio: number) => ({
  fichaId: `f${i}`, codigo: `C${i}`, dataColeta: `2026-11-0${i}`, status: "validado", desvio,
});
const quatro = (desvio: number) => [1, 2, 3, 4].map((i) => f(i, desvio));

beforeEach(() => {
  m.listFichas.mockReset();
  m.getLimite.mockReset().mockImplementation(async (_o: unknown, tipo: string) =>
    tipo === "tolerancia_teor_contrato"
      ? { tolerancia_pct: 0.3, tolerancia_media_pct: 0.3 }
      : { tol_percent: 5, tol_media_percent: 5, janela_m: 100 }
  );
});

describe("situacaoLaboratorioLote", () => {
  it("lê as fichas como dono, travado na obra do usuário", async () => {
    m.listFichas.mockResolvedValue({ teor: quatro(0.1), espessura: quatro(1), leituraFalhou: false });
    await situacaoLaboratorioLote("obra-1", "lote-1");
    expect(m.listFichas).toHaveBeenCalledWith("lote-1", { comoDono: { obraId: "obra-1" } });
  });

  it("teor e espessura dentro da tolerância da média: aprovado", async () => {
    m.listFichas.mockResolvedValue({ teor: quatro(0.1), espessura: quatro(1), leituraFalhou: false });
    expect(await situacaoLaboratorioLote("obra-1", "lote-1")).toBe("aprovado");
  });

  it("teor fora da tolerância da média: reprovado", async () => {
    m.listFichas.mockResolvedValue({ teor: quatro(0.5), espessura: quatro(1), leituraFalhou: false });
    expect(await situacaoLaboratorioLote("obra-1", "lote-1")).toBe("reprovado");
  });

  it("menos de 4 fichas: aguardando laboratório", async () => {
    m.listFichas.mockResolvedValue({ teor: quatro(0.1).slice(0, 2), espessura: quatro(1), leituraFalhou: false });
    expect(await situacaoLaboratorioLote("obra-1", "lote-1")).toBe("aguardando");
  });

  it("leitura falhou: aguardando (nunca aprova nem reprova no escuro)", async () => {
    m.listFichas.mockResolvedValue({ teor: [], espessura: [], leituraFalhou: true });
    expect(await situacaoLaboratorioLote("obra-1", "lote-1")).toBe("aguardando");
  });

  it("devolve só a palavra (sem média, sem ficha, sem número)", async () => {
    m.listFichas.mockResolvedValue({ teor: quatro(0.5), espessura: quatro(1), leituraFalhou: false });
    const r = await situacaoLaboratorioLote("obra-1", "lote-1");
    expect(typeof r).toBe("string");
  });
});
