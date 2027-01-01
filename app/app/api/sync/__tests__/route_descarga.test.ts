/**
 * T-250 fatia 6 — `/api/sync` com o kind `descarga_create`: valida pelo schema da descarga (o mesmo da
 * online + hora e GPS do celular) e repassa a `sincronizarDescargaOffline` (lib/descarga/sync). A descarga é
 * da obra: feita em outra obra ativa fica pendente (409 origem divergente).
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
vi.mock("@/lib/carga/sync", () => ({ sincronizarSaidaOffline: vi.fn() }));
vi.mock("@/lib/descarga/sync", () => ({ sincronizarDescargaOffline: h.sincronizar }));

import { POST } from "../route";

const U = (n: number) => `11111111-1111-4111-8111-11111111111${n}`;
const DESCARGA = {
  descarga_id: U(0), obra_id: "00000000-0000-0000-0000-00000000000a", codigo: "K7M2-Q9T6", rodovia: "br-116", km: "410,05",
  faixa: "faixa_a", temperatura_c: "152", termometro_id: U(4), aplicacao_id: U(5), aplicacao_nova: null,
  data_hora: "2026-12-01T12:00:00.000Z", gps: null,
};

async function enviar(body: unknown) {
  const req = new Request("http://localhost/api/sync", { method: "POST", body: JSON.stringify(body) });
  const res = await POST(req as never);
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/sync — descarga_create", () => {
  beforeEach(() => h.sincronizar.mockReset().mockResolvedValue({ status: 200, body: { ok: true, inserted: true, conferencia: [] } }));

  it("valida e repassa os dados convertidos (km número, rodovia em maiúsculas)", async () => {
    const r = await enviar({ id: U(9), kind: "descarga_create", descarga: DESCARGA });
    expect(r.status).toBe(200);
    expect(h.sincronizar.mock.calls[0][0]).toEqual(expect.objectContaining({ km: 410.05, rodovia: "BR-116", codigo: "K7M2-Q9T6" }));
  });

  it("item da fila com faixa antiga (faixa_a) chega ao módulo como faixa_1", async () => {
    await enviar({ id: U(9), kind: "descarga_create", descarga: DESCARGA });
    expect(h.sincronizar.mock.calls[0][0]).toEqual(expect.objectContaining({ faixa: "faixa_1" }));
  });

  it("6b: repassa o horário da fila (clientUpdatedAt) para a regra das 24 h", async () => {
    await enviar({ id: U(9), kind: "descarga_create", descarga: DESCARGA, clientUpdatedAt: "2026-11-30T10:00:00.000Z" });
    expect(h.sincronizar).toHaveBeenCalledWith(expect.anything(), "2026-11-30T10:00:00.000Z");
  });

  it("feita em outra obra ativa: 409 (fica pendente até voltar àquela obra)", async () => {
    const r = await enviar({ id: U(9), kind: "descarga_create", descarga: DESCARGA, origemObraId: "00000000-0000-0000-0000-00000000000b", origemUserId: "00000000-0000-0000-0000-000000000001" });
    expect(r.status).toBe(409);
    expect(h.sincronizar).not.toHaveBeenCalled();
  });

  it("dados inválidos = 400 sem gravar", async () => {
    const r = await enviar({ id: U(9), kind: "descarga_create", descarga: { ...DESCARGA, codigo: "OOOO-1111" } });
    expect(r.status).toBe(400);
    expect(h.sincronizar).not.toHaveBeenCalled();
  });

  it("devolve o status do módulo (503 = carga ainda não sincronizada, tenta de novo)", async () => {
    h.sincronizar.mockResolvedValue({ status: 503, body: { ok: false, code: "server_error", error: "x" } });
    expect((await enviar({ id: U(9), kind: "descarga_create", descarga: DESCARGA })).status).toBe(503);
  });
});
