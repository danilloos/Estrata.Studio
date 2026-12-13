import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  ctx: { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false } as unknown,
  visivel: true,
}));

vi.mock("@/lib/auth", async (orig) => ({
  ...(await orig<typeof import("@/lib/auth")>()),
  autorizar: () => Promise.resolve(m.ctx),
}));
const { reordenar, arquivar } = vi.hoisted(() => ({
  reordenar: vi.fn(() => Promise.resolve({ ok: true })),
  arquivar: vi.fn(() => Promise.resolve({ ok: true })),
}));
vi.mock("@/lib/sondagem/unidades_admin", () => ({
  concessaoVisivel: () => Promise.resolve(m.visivel),
  reordenarUnidades: reordenar,
  arquivarUnidade: arquivar,
  atualizarUnidade: vi.fn(() => Promise.resolve({ ok: true })),
  criarUnidade: vi.fn(() => Promise.resolve({ ok: true })),
  restaurarCatalogoPadrao: vi.fn(() => Promise.resolve({ ok: true, adicionadas: 1, reativadas: [] })),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient: vi.fn() }));

import {
  arquivarUnidadeAction,
  atualizarUnidadeAction,
  criarUnidadeAction,
  reordenarUnidadesAction,
  restaurarPadraoAction,
} from "../actions";

const P = "33333333-3333-3333-3333-333333333333";
const U = "44444444-4444-4444-4444-444444444444";

beforeEach(() => {
  m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false };
  m.visivel = true;
  vi.clearAllMocks();
});

describe("autorização das actions de unidades", () => {
  it("nega quem não é admin", async () => {
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: false, isPlatformAdmin: false };
    expect((await reordenarUnidadesAction(P, [U])).ok).toBe(false);
    expect((await arquivarUnidadeAction(P, U)).ok).toBe(false);
    expect((await restaurarPadraoAction(P)).ok).toBe(false);
    expect(reordenar).not.toHaveBeenCalled();
  });
  it("nega sessão ausente e concessão invisível", async () => {
    m.ctx = null;
    expect((await arquivarUnidadeAction(P, U)).ok).toBe(false);
    m.ctx = { userId: "u", tenantId: "t", isTenantAdmin: true, isPlatformAdmin: false };
    m.visivel = false;
    expect((await arquivarUnidadeAction(P, U)).ok).toBe(false);
    expect(arquivar).not.toHaveBeenCalled();
  });
  it("recusa ids que não são uuid", async () => {
    expect((await reordenarUnidadesAction("x", [U])).ok).toBe(false);
    expect((await reordenarUnidadesAction(P, ["nao-uuid"])).ok).toBe(false);
  });
  it("repassa a lista completa ao reordenar", async () => {
    expect((await reordenarUnidadesAction(P, [U])).ok).toBe(true);
    expect(reordenar).toHaveBeenCalledWith(P, [U]);
  });
  it("valida o código e a cor da unidade nova", async () => {
    const base = { nome: "X", grupo: "rocha", cor_hex: "#112233", hachura: null };
    expect((await criarUnidadeAction(P, { ...base, codigo: "Rocha Boa" })).ok).toBe(false);
    expect((await criarUnidadeAction(P, { ...base, codigo: "ok", cor_hex: "azul" })).ok).toBe(false);
    expect((await criarUnidadeAction(P, { ...base, codigo: "ok_1" })).ok).toBe(true);
  });
  it("hachura só dos nomes que o desenho conhece (ou nenhuma)", async () => {
    const base = { nome: "X", grupo: "rocha", cor_hex: "#112233", codigo: "ok_2" };
    expect((await criarUnidadeAction(P, { ...base, hachura: "xadrez_inventado" })).ok).toBe(false);
    expect((await criarUnidadeAction(P, { ...base, hachura: "<script>" })).ok).toBe(false);
    expect((await criarUnidadeAction(P, { ...base, hachura: "tijolo" })).ok).toBe(true);
    expect((await criarUnidadeAction(P, { ...base, hachura: null })).ok).toBe(true);
    expect((await atualizarUnidadeAction(P, U, { nome: "X", grupo: "rocha", cor_hex: "#112233", hachura: "inventada" })).ok).toBe(false);
  });
});
