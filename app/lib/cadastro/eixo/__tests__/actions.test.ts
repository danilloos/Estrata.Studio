import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  ctx: { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false } as unknown,
  rpc: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  autorizar: () => Promise.resolve(m.ctx),
}));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: async () => ({ rpc: m.rpc }) }));
vi.mock("next/cache", () => ({ revalidatePath: m.revalidate }));

import { gerarEixosPrincipaisAction } from "../actions";

const P = "33333333-3333-3333-3333-333333333333";

beforeEach(() => {
  m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false };
  m.rpc.mockReset().mockResolvedValue({ data: [{ criados: 2, atualizados: 1 }], error: null });
  m.revalidate.mockReset();
});

describe("gerarEixosPrincipaisAction", () => {
  it("administrador gera e a lista é revalidada", async () => {
    const r = await gerarEixosPrincipaisAction(P);
    expect(r).toEqual({ ok: true, criados: 2, atualizados: 1 });
    expect(m.rpc).toHaveBeenCalledWith("cadastro_gerar_eixos_principais", { p_projeto: P });
    expect(m.revalidate).toHaveBeenCalledWith("/cadastro");
  });

  it("quem não administra é recusado sem chamar o banco", async () => {
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: false, isPlatformAdmin: false };
    const r = await gerarEixosPrincipaisAction(P);
    expect(r.ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sem sessão é recusado", async () => {
    m.ctx = null;
    expect((await gerarEixosPrincipaisAction(P)).ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("id de concessão inválido é recusado sem chamar o banco", async () => {
    const r = await gerarEixosPrincipaisAction("nao-e-uuid");
    expect(r.ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("recusa do banco (42501) vira a frase de permissão, classificada por SQLSTATE", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "qualquer texto" } });
    const r = await gerarEixosPrincipaisAction(P);
    expect(r).toEqual({ ok: false, error: "Sem permissão para gerar os eixos desta concessão." });
  });

  it("função ainda não aplicada no banco (42883) vira aviso de atualização pendente", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "function does not exist" } });
    const r = await gerarEixosPrincipaisAction(P);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/atualiza/i);
  });

  it("outro erro do banco devolve a frase padrão, sem o texto do banco", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "detalhe interno" } });
    const r = await gerarEixosPrincipaisAction(P);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain("detalhe interno");
  });
});
