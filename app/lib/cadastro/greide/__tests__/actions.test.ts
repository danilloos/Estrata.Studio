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

import { carregarPerfilAction } from "../actions";

const E = "44444444-4444-4444-4444-444444444444";

beforeEach(() => {
  m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false };
  m.rpc.mockReset().mockResolvedValue({ data: 12, error: null });
  m.revalidate.mockReset();
});

describe("carregarPerfilAction", () => {
  it("administrador carrega o perfil e a tela do cadastro é revalidada", async () => {
    const r = await carregarPerfilAction(E);
    expect(r).toEqual({ ok: true, pontos: 12 });
    expect(m.rpc).toHaveBeenCalledWith("cadastro_carregar_perfil", { p_eixo: E });
    expect(m.revalidate).toHaveBeenCalledWith("/cadastro");
  });

  it("quem não administra é recusado sem chamar o banco", async () => {
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: false, isPlatformAdmin: false };
    const r = await carregarPerfilAction(E);
    expect(r.ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("sem sessão é recusado", async () => {
    m.ctx = null;
    expect((await carregarPerfilAction(E)).ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("id de eixo inválido é recusado sem chamar o banco", async () => {
    const r = await carregarPerfilAction("nao-e-uuid");
    expect(r.ok).toBe(false);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("recusa do banco (42501) vira a frase de permissão, classificada por SQLSTATE", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "qualquer texto" } });
    expect(await carregarPerfilAction(E)).toEqual({ ok: false, error: "Sem permissão para carregar o perfil deste eixo." });
  });

  it("eixo que não é principal (23514) explica o motivo", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "23514", message: "texto do banco" } });
    const r = await carregarPerfilAction(E);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/principal/i);
  });

  it("função ainda não aplicada no banco (42883) vira aviso de atualização pendente", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42883", message: "function does not exist" } });
    const r = await carregarPerfilAction(E);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/atualiza/i);
  });

  it("outro erro do banco devolve a frase padrão, sem o texto do banco", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "detalhe interno" } });
    const r = await carregarPerfilAction(E);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).not.toContain("detalhe interno");
  });
});
