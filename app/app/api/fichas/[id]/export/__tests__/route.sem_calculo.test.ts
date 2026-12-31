/** T-283 F8 (D4b): ficha sem `resultado_calc` gravado sai com o mesmo cálculo da tela (limites da obra). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  ficha: {} as Record<string, unknown>,
  exportar: vi.fn(),
  renderPdf: vi.fn(),
  calcularFicha: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "obra-1" }) }) }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ select: () => ({ maybeSingle: async () => ({ data: { nome: "T", logo_url: null } }) }) }),
    // P-04: a rota pergunta pode_ver_relatorios antes de ler a ficha; aqui o papel vê relatórios.
    rpc: async () => ({ data: true, error: null }),
  }),
}));
vi.mock("@/lib/ficha/assinatura_leitura", () => ({
  situacaoDaAssinatura: async () => ({ assinatura: { nome: "Pessoa Exemplo", funcao: "Laboratorista", laboratorio: "Lab", em: "2031-08-02T15:30:00Z" }, anulada: false }),
}));
vi.mock("@/lib/amostra_campo/queries", () => ({ amostraDaFicha: async () => ({ material: null, exige: false, amostra: null }) }));
vi.mock("@/lib/ficha/queries", () => ({ getFichaById: async () => h.ficha }));
vi.mock("@/lib/ficha/calculo", () => ({ calcularFicha: h.calcularFicha }));
vi.mock("@/lib/ficha/valores_projeto", () => ({
  valoresDeProjeto: async () => ({ v: 1 }),
  brutoDeProjeto: async () => ({ b: 2 }),
  resolverFe02Ref: async () => ({ invalida: false, codigo: undefined }),
}));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({ getSpec: () => ({ fe_code: "FE17" }) }));
vi.mock("@/lib/export/excel", () => ({ EXPORTERS: { FE17: h.exportar } }));
vi.mock("@/lib/export/pdf/render", () => ({ renderPdf: h.renderPdf }));

import { GET } from "../route";

const CALCULADO = { resultadoCalc: { status_x: "aprovado" }, limites: { lim_x: 5 } };

function pedir(format: "xlsx" | "pdf") {
  const req = { nextUrl: new URL(`http://localhost/api/fichas/f1/export?format=${format}`) };
  return GET(req as never, { params: Promise.resolve({ id: "f1" }) });
}

describe("GET /api/fichas/[id]/export sem resultado gravado", () => {
  beforeEach(() => {
    h.exportar.mockReset().mockResolvedValue(Buffer.from("x"));
    h.renderPdf.mockReset().mockResolvedValue(Buffer.from("x"));
    h.calcularFicha.mockReset().mockResolvedValue(CALCULADO);
    h.ficha = {
      id: "f1", fe_code: "FE17", variante: null, codigo_exibicao: "F-1", projeto_dosagem_id: "p1", status: "validado",
      atributos: { a: 1 }, resultado_bruto: { r: 1 }, resultado_calc: null, limites_aplicados: null,
    };
  });

  it("Excel: calcula com os limites da obra e entrega ao gerador", async () => {
    await pedir("xlsx");
    expect(h.calcularFicha).toHaveBeenCalledWith(expect.objectContaining({ feCode: "FE17", obraId: "obra-1" }));
    expect(h.exportar.mock.calls[0][0]).toMatchObject({
      resultado_calc: CALCULADO.resultadoCalc,
      limites_aplicados: CALCULADO.limites,
    });
  });

  it("PDF: mesmo cálculo", async () => {
    await pedir("pdf");
    expect(h.renderPdf.mock.calls[0][1]).toMatchObject({
      resultado_calc: CALCULADO.resultadoCalc,
      limites_aplicados: CALCULADO.limites,
    });
  });

  it("resultado vazio ({}) também recalcula", async () => {
    h.ficha.resultado_calc = {};
    await pedir("xlsx");
    expect(h.calcularFicha).toHaveBeenCalledTimes(1);
  });

  it("resultado gravado não é recalculado", async () => {
    h.ficha.resultado_calc = { status_x: "reprovado" };
    await pedir("xlsx");
    expect(h.calcularFicha).not.toHaveBeenCalled();
    expect(h.exportar.mock.calls[0][0].resultado_calc).toEqual({ status_x: "reprovado" });
  });

  it("falha no cálculo não derruba o export (segue com a ficha como está)", async () => {
    h.calcularFicha.mockRejectedValue(new Error("falhou"));
    const res = await pedir("xlsx");
    expect(res.status).toBe(200);
  });
});
