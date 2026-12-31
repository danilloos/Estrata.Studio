/** 0259 (DECISÃO-520 e 522): o PDF só sai assinado; a ficha decidida antes sai com a nota; a planilha não muda. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PDF_SEM_ASSINATURA } from "@/lib/ficha/assinatura";

const h = vi.hoisted(() => ({ status: "validado", situacao: null as unknown, renderPdf: vi.fn(), registrar: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "obra-1" }) }) }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ select: () => ({ maybeSingle: async () => ({ data: { nome: "Concessionária Exemplo", logo_url: null, cor_acento: null }, error: null }) }) }),
  }),
}));
vi.mock("@/lib/auth", () => ({
  ACTIVE_OBRA_COOKIE: "c",
  SEM_ACESSO_RELATORIOS: "sem acesso",
  ehSoLaboratorio: async () => false,
  obraDaFicha: async () => null,
  podeVerFichas: async () => true,
  exportacoesDaFicha: async () => ({ pdf: true, xlsx: true }),
}));
vi.mock("@/lib/amostra_campo/queries", () => ({ amostraDaFicha: async () => ({ material: null, exige: false, amostra: null }) }));
vi.mock("@/lib/ficha/queries", () => ({
  getFichaById: async () => ({ id: "f1", fe_code: "FE17", codigo_exibicao: "F-1", status: h.status, resultado_calc: { x: 1 }, atributos: {} }),
  nomeDoUsuario: async () => "Fulano",
  registrarEmissaoFicha: h.registrar,
}));
vi.mock("@/lib/ficha/assinatura_leitura", () => ({ situacaoDaAssinatura: async () => h.situacao }));
vi.mock("@/lib/ficha/valores_projeto", () => ({ resolverFe02Ref: async () => ({ invalida: false }) }));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ origemGmmParaLaudo: async () => undefined }));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({ getSpec: () => ({ fe_code: "FE17" }) }));
vi.mock("@/lib/export/excel", () => ({ EXPORTERS: { FE17: async () => Buffer.from("PK") } }));
vi.mock("@/lib/export/pdf/render", () => ({ renderPdf: h.renderPdf }));

import { GET } from "../route";

const pedir = (formato: string) =>
  GET({ nextUrl: new URL(`http://localhost/api/fichas/f1/export?format=${formato}`) } as never, { params: Promise.resolve({ id: "f1" }) });
const ASSINADA = { assinatura: { nome: "Pessoa Exemplo", funcao: "Laboratorista", laboratorio: "Lab", em: "2031-08-02T15:30:00Z" }, anulada: false };

beforeEach(() => {
  h.renderPdf.mockReset().mockResolvedValue(Buffer.from("%PDF"));
  h.registrar.mockReset().mockResolvedValue(true);
  h.status = "validado";
  h.situacao = ASSINADA;
});

describe("GET /api/fichas/[id]/export e a assinatura", () => {
  it("assinada: o PDF sai com o bloco de quem assinou, validada ou ainda em ensaio", async () => {
    for (const status of ["validado", "em_ensaio"]) {
      h.status = status;
      expect((await pedir("pdf")).status).toBe(200);
      expect(h.renderPdf.mock.lastCall!.at(-1)).toMatchObject({ pares: [{ valor: "Pessoa Exemplo" }, {}, {}, {}] });
    }
  });

  it("sem assinatura ou com ela anulada: 403, nada gerado nem registrado", async () => {
    h.status = "em_ensaio";
    h.situacao = { assinatura: null, anulada: false };
    const r = await pedir("pdf");
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: PDF_SEM_ASSINATURA });
    h.status = "validado";
    h.situacao = { assinatura: null, anulada: true };
    expect((await pedir("pdf")).status).toBe(403);
    expect(h.renderPdf).not.toHaveBeenCalled();
    expect(h.registrar).not.toHaveBeenCalled();
  });

  it("validada antes da assinatura existir: sai com a nota", async () => {
    h.situacao = { assinatura: null, anulada: false };
    expect((await pedir("pdf")).status).toBe(200);
    expect(h.renderPdf.mock.lastCall!.at(-1)).toEqual({ pares: [], nota: "Validada antes da assinatura eletrônica." });
  });

  it("assinatura que não deu para ler: 500, o PDF não sai", async () => {
    h.situacao = null;
    expect((await pedir("pdf")).status).toBe(500);
    expect(h.renderPdf).not.toHaveBeenCalled();
  });

  it("a planilha não depende da assinatura", async () => {
    h.situacao = null;
    expect((await pedir("xlsx")).status).toBe(200);
  });
});
