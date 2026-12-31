/**
 * T-227 S3b.4b — o PDF da FE04 imprime a FE02 de referência só quando ela vale
 * (mesmas regras da grade, via resolverFe02Ref).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  resolver: vi.fn(),
  renderPdf: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({
  estourouLimite: () => false,
  respostaRateLimit: () => new Response(null, { status: 429 }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "obra-1" }) }) }));
// P-04: a exportação pergunta podeVerRelatorios; aqui o papel vê (o 403 por papel tem teste próprio).
vi.mock("@/lib/auth", () => ({
  ACTIVE_OBRA_COOKIE: "pavicycle_obra_id",
  podeVerRelatorios: async () => true,
  podeVerFichas: async () => true,
  exportacoesDaFicha: async () => ({ pdf: true, xlsx: true }),
  obraDaFicha: async () => null,
  ehSoLaboratorio: async () => false,
  SEM_ACESSO_RELATORIOS: "sem acesso a relatórios",
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ select: () => ({ maybeSingle: async () => ({ data: { nome: "T", logo_url: null } }) }) }),
  }),
}));
vi.mock("@/lib/ficha/assinatura_leitura", () => ({
  situacaoDaAssinatura: async () => ({ assinatura: { nome: "Pessoa Exemplo", funcao: "Laboratorista", laboratorio: "Lab", em: "2031-08-02T15:30:00Z" }, anulada: false }),
}));
vi.mock("@/lib/amostra_campo/queries", () => ({ amostraDaFicha: async () => ({ material: null, exige: false, amostra: null }) }));
vi.mock("@/lib/ficha/queries", () => ({
  getFichaById: async () => ({
    id: "f1",
    fe_code: "FE04",
    status: "validado",
    variante: null,
    codigo_exibicao: "FE04-1",
    atributos: { fe02_ref_id: "r1" },
  }),
}));
vi.mock("@/lib/ficha/valores_projeto", () => ({ resolverFe02Ref: (...a: unknown[]) => h.resolver(...a) }));
vi.mock("@/lib/export/excel", () => ({ EXPORTERS: {} }));
vi.mock("@/lib/export/pdf/render", () => ({ renderPdf: (...a: unknown[]) => h.renderPdf(...a) }));
vi.mock("@/lib/domain/ficha_catalogo/_helpers", () => ({ getSpec: () => ({ fe_code: "FE04" }) }));

import { GET } from "../fichas/[id]/export/route";

const chamar = () =>
  GET(
    { nextUrl: new URL("http://localhost/api/fichas/f1/export?format=pdf") } as never,
    { params: Promise.resolve({ id: "f1" }) } as never
  );

describe("GET /api/fichas/[id]/export?format=pdf — FE02 de referência", () => {
  beforeEach(() => {
    h.resolver.mockReset();
    h.renderPdf.mockReset().mockResolvedValue(Buffer.from("pdf"));
  });

  it("FE02 válida: imprime o código", async () => {
    h.resolver.mockResolvedValue({ valores: {}, invalida: false, codigo: "FE02-0007" });
    await chamar();
    expect(h.resolver).toHaveBeenCalledWith("FE04", "r1", "obra-1");
    expect(h.renderPdf.mock.calls[0][4]).toBe("FE02-0007");
  });

  it("FE02 inválida: não imprime referência", async () => {
    h.resolver.mockResolvedValue({ valores: {}, invalida: true });
    await chamar();
    expect(h.renderPdf.mock.calls[0][4]).toBeUndefined();
  });
});
