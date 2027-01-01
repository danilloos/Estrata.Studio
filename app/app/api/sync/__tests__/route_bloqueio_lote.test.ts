/**
 * A regra "bloquear lote exige gestor" (configurada pelo cliente) vale também para o envio da fila sem internet,
 * e vale a da obra do lote, não a da obra ativa no aparelho.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const OBRA_ATIVA = "00000000-0000-0000-0000-00000000000a";
const OBRA_DO_LOTE = "00000000-0000-0000-0000-00000000000b";
const USER = "00000000-0000-0000-0000-000000000001";
const LOTE = "00000000-0000-0000-0000-000000000011";

const h = vi.hoisted(() => ({
  lote: { data: null as { obra_id: string } | null, error: null as unknown },
  papel: { admin: false, gestorDe: null as string | null },
  gate: vi.fn(),
  gravar: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: OBRA_ATIVA }) }) }));
vi.mock("@/lib/gate/queries", () => ({ getGateEfetivo: h.gate }));
vi.mock("@/lib/supabase-server", () => ({
  comMomentoDoRegistro: (_iso: string | undefined, fazer: () => Promise<unknown>) => fazer(),
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: USER } } }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => h.lote }) }) }),
    rpc: async (nome: string, args: { p_obra?: string }) => {
      if (nome === "user_has_obra") return { data: true, error: null };
      if (nome === "is_tenant_admin") return { data: h.papel.admin, error: null };
      if (nome === "user_is_gestor_for_obra") return { data: h.papel.gestorDe === args.p_obra, error: null };
      return h.gravar(nome, args);
    },
  }),
}));

import { POST } from "../route";

async function enviar(novoStatus: string) {
  const body = {
    id: "00000000-0000-0000-0000-0000000000f1",
    kind: "lote_status_update",
    targetId: LOTE,
    novoStatus,
    justificativa: "Temperatura fora da faixa na saída.",
    clientUpdatedAt: "2026-11-19T10:00:00.000Z",
  };
  const res = await POST(new Request("http://localhost/api/sync", { method: "POST", body: JSON.stringify(body) }) as never);
  return { status: res.status, json: (await res.json()) as { ok: boolean; code?: string; error?: string } };
}

describe("POST /api/sync: bloquear lote segue a regra do cliente", () => {
  beforeEach(() => {
    h.lote = { data: { obra_id: OBRA_DO_LOTE }, error: null };
    h.papel = { admin: false, gestorDe: null };
    h.gate.mockReset().mockResolvedValue({ exigeGestor: true, exigeJustificativa: true });
    h.gravar.mockReset().mockResolvedValue({
      data: { applied: true, previous_status: "rascunho", current_status: "bloqueado" },
      error: null,
    });
  });

  it("recusa quem não é gestor, sem gravar, e consulta a regra da obra do lote", async () => {
    const r = await enviar("bloqueado");
    expect(r.status).toBe(403);
    expect(r.json.code).toBe("forbidden");
    expect(r.json.error).toMatch(/gestor/i);
    expect(h.gate).toHaveBeenCalledWith(OBRA_DO_LOTE, "bloquear_lote");
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("ser gestor só da obra ativa não basta", async () => {
    h.papel.gestorDe = OBRA_ATIVA;
    expect((await enviar("bloqueado")).status).toBe(403);
    expect(h.gravar).not.toHaveBeenCalled();
  });

  it("aceita o gestor da obra do lote e o administrador do cliente", async () => {
    h.papel.gestorDe = OBRA_DO_LOTE;
    expect((await enviar("bloqueado")).status).toBe(200);
    h.papel = { admin: true, gestorDe: null };
    expect((await enviar("bloqueado")).status).toBe(200);
    expect(h.gravar).toHaveBeenCalledTimes(2);
  });

  it("sem a exigência, o operador bloqueia como antes", async () => {
    h.gate.mockResolvedValue({ exigeGestor: false, exigeJustificativa: true });
    expect((await enviar("bloqueado")).status).toBe(200);
  });

  it("outra mudança de situação não consulta a regra", async () => {
    expect((await enviar("valido")).status).toBe(200);
    expect(h.gate).not.toHaveBeenCalled();
  });

  it("lote que a pessoa não vê é 404; falha de leitura é temporária e fica na fila", async () => {
    h.lote = { data: null, error: null };
    expect((await enviar("bloqueado")).status).toBe(404);
    h.lote = { data: null, error: { code: "08006", message: "x" } };
    expect((await enviar("bloqueado")).status).toBeGreaterThanOrEqual(500);
    expect(h.gravar).not.toHaveBeenCalled();
  });
});
