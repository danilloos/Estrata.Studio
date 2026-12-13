/**
 * T-250 fatia 6 — `POST /api/sync/descarga-fotos`: as 2 fotos da descarga feita sem internet (termômetro e
 * descarga estampada) sobem depois. Sessão obrigatória (401), fotos validadas pelo conteúdo (400), regra em
 * lib/descarga/sync.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ anexar: vi.fn(), user: { id: "u-1" } as { id: string } | null }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }),
}));
vi.mock("@/lib/descarga/sync", () => ({ anexarFotosDescargaOffline: h.anexar }));

import { POST } from "../route";

const ID = "11111111-1111-4111-8111-111111111110";
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1])], "f.jpg", { type: "image/jpeg" });
function form(campos: Record<string, string | File>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}
async function enviar(fd: FormData) {
  const req = new Request("http://localhost/api/sync/descarga-fotos", { method: "POST" });
  Object.defineProperty(req, "formData", { value: async () => fd });
  const res = await POST(req as never);
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/sync/descarga-fotos", () => {
  beforeEach(() => {
    h.user = { id: "u-1" };
    h.anexar.mockReset().mockResolvedValue({ status: 200, body: { ok: true, inserted: true } });
  });

  it("valida as 2 fotos e repassa", async () => {
    const r = await enviar(form({ descarga_id: ID, foto_termometro: jpeg(), foto_descarga: jpeg() }));
    expect(r.status).toBe(200);
    expect(h.anexar).toHaveBeenCalledWith(ID, expect.objectContaining({ termometro: expect.any(Object), descarga: expect.any(Object) }));
  });

  it("faltando foto = 400; sem sessão = 401", async () => {
    expect((await enviar(form({ descarga_id: ID, foto_termometro: jpeg() }))).status).toBe(400);
    h.user = null;
    expect((await enviar(form({ descarga_id: ID, foto_termometro: jpeg(), foto_descarga: jpeg() }))).status).toBe(401);
    expect(h.anexar).not.toHaveBeenCalled();
  });
});
