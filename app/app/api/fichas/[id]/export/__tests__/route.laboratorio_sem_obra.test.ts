/**
 * Acabamento do laboratório (DECISÃO-374): o laboratório não tem obra ativa. A exportação responde a ele com a recusa de
 * permissão (403, mensagem de "Ver relatórios"), não com "Obra ativa não selecionada" (400). Quem não é só-laboratório
 * e está sem obra ativa segue com 400. A ficha nunca é lida em nenhum dos dois casos.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

const h = vi.hoisted(() => ({ soLab: true, getFichaById: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }),
    rpc: h.rpc,
  }),
}));
vi.mock("@/lib/ficha/assinatura_leitura", () => ({
  situacaoDaAssinatura: async () => ({ assinatura: { nome: "Pessoa Exemplo", funcao: "Laboratorista", laboratorio: "Lab", em: "2031-08-02T15:30:00Z" }, anulada: false }),
}));
vi.mock("@/lib/amostra_campo/queries", () => ({ amostraDaFicha: async () => ({ material: null, exige: false, amostra: null }) }));
vi.mock("@/lib/ficha/queries", () => ({ getFichaById: h.getFichaById }));

import { GET } from "../route";

const pedir = () =>
  GET({ nextUrl: new URL("http://localhost/api/fichas/f1/export?format=xlsx") } as never, {
    params: Promise.resolve({ id: "f1" }),
  });

beforeEach(() => {
  h.getFichaById.mockReset();
  h.rpc.mockReset().mockImplementation(async (fn: string) =>
    fn === "eh_so_laboratorio" ? { data: h.soLab, error: null } : { data: false, error: null }
  );
});

describe("GET /api/fichas/[id]/export — sem obra ativa", () => {
  // 0228: o laboratório baixa (a obra vem da ficha, ver route.emissao.test.ts). Ficha que a RLS não mostra a ele: 404, sem ler a ficha.
  it("só-laboratório com ficha fora da concessão dele: 404, sem ler a ficha", async () => {
    h.soLab = true;
    const res = await pedir();
    expect(res.status).toBe(404);
    expect(h.getFichaById).not.toHaveBeenCalled();
  });

  it("outro papel sem obra ativa: continua 400", async () => {
    h.soLab = false;
    const res = await pedir();
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/Obra ativa/);
    expect(h.getFichaById).not.toHaveBeenCalled();
  });
});
