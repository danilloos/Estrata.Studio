/**
 * T-250 fatia 5 — `/api/sync` com o kind `saida_create`: valida pelo schema da saída (o mesmo da online,
 * mais id/código/hora do celular) e repassa a `sincronizarSaidaOffline` (lib/carga/sync).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ sincronizar: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false, respostaRateLimit: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "00000000-0000-0000-0000-00000000000a" }) }) }));
vi.mock("@/lib/supabase-server", () => ({
  comMomentoDoRegistro: (_iso: string | undefined, fazer: () => Promise<unknown>) => fazer(),
  createServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "00000000-0000-0000-0000-000000000001" } } }) },
    rpc: async () => ({ data: true, error: null }),
  }),
}));
vi.mock("@/lib/carga/sync", () => ({ sincronizarSaidaOffline: h.sincronizar }));

import { POST } from "../route";

const U = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
const SAIDA = {
  saida_id: U(0), lote_id: U(1), caminhao_id: U(2), obra_id: U(3), termometro_id: U(4), rodovia: "br-116", km: "410,5",
  sentido: "norte", faixa: "faixa_a", peso_t: "18", temperatura_c: "160", ticket_balanca: "TK-1", codigo: "FFNA-AA2C",
  data_hora: "2026-12-01T12:00:00.000Z", gps: null, copia_desatualizada: false,
};

async function enviar(body: unknown) {
  const req = new Request("http://localhost/api/sync", { method: "POST", body: JSON.stringify(body) });
  const res = await POST(req as never);
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/sync — saida_create", () => {
  beforeEach(() => h.sincronizar.mockReset().mockResolvedValue({ status: 200, body: { ok: true, inserted: true, saidaId: U(0) } }));

  it("valida e repassa os dados já convertidos (km e peso como número, rodovia em maiúsculas)", async () => {
    const r = await enviar({ id: U(9), kind: "saida_create", saida: SAIDA });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: true, saidaId: U(0), serverNow: expect.any(String) });
    expect(h.sincronizar).toHaveBeenCalledWith(expect.objectContaining({ km: 410.5, peso_t: 18, rodovia: "BR-116", codigo: "FFNA-AA2C" }));
  });

  it("item da fila com faixa antiga (faixa_a) chega ao módulo como faixa_1", async () => {
    await enviar({ id: U(9), kind: "saida_create", saida: SAIDA });
    expect(h.sincronizar.mock.calls[0][0]).toEqual(expect.objectContaining({ faixa: "faixa_1" }));
  });

  it("5b: saída feita em outra obra ativa (mesmo usuário) NÃO é recusada por origem; de outro usuário, é", async () => {
    const outraObra = "00000000-0000-0000-0000-00000000000b";
    const r = await enviar({ id: U(9), kind: "saida_create", saida: SAIDA, origemObraId: outraObra, origemUserId: "00000000-0000-0000-0000-000000000001" });
    expect(r.status).toBe(200);
    const r2 = await enviar({ id: U(9), kind: "saida_create", saida: SAIDA, origemObraId: outraObra, origemUserId: "00000000-0000-0000-0000-000000000002" });
    expect(r2.status).toBe(409);
  });

  it("dados inválidos (código fora do alfabeto) = 400 sem gravar", async () => {
    const r = await enviar({ id: U(9), kind: "saida_create", saida: { ...SAIDA, codigo: "OOOO-1111" } });
    expect(r.status).toBe(400);
    expect(h.sincronizar).not.toHaveBeenCalled();
  });

  it("devolve o status escolhido pelo módulo (ex.: 403 permanente)", async () => {
    h.sincronizar.mockResolvedValue({ status: 403, body: { ok: false, code: "forbidden", error: "x" } });
    const r = await enviar({ id: U(9), kind: "saida_create", saida: SAIDA });
    expect(r.status).toBe(403);
    expect(r.json.code).toBe("forbidden");
  });
});
