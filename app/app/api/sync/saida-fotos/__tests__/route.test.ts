/**
 * T-250 fatia 5 (L27) — `POST /api/sync/saida-fotos`: as 3 fotos da saída feita sem internet sobem depois
 * da saída. Sessão obrigatória (401), fotos validadas pelo conteúdo (400 permanente), regra em lib/carga/sync.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ anexar: vi.fn(), user: { id: "u-1" } as { id: string } | null }));
vi.mock("@/lib/rate-limit", () => ({ estourouLimite: () => false }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: h.user } }) } }),
}));
vi.mock("@/lib/carga/sync", () => ({ anexarFotosSaidaOffline: h.anexar }));

import { POST } from "../route";

const ID = "11111111-1111-4111-8111-111111111110";
const jpeg = () => new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1])], "f.jpg", { type: "image/jpeg" });
function form(campos: Record<string, string | File>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return fd;
}
async function enviar(fd: FormData) {
  // jsdom: o File volta do Request.formData() de outra implementação; entrega o FormData direto.
  const req = new Request("http://localhost/api/sync/saida-fotos", { method: "POST" });
  Object.defineProperty(req, "formData", { value: async () => fd });
  const res = await POST(req as never);
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

describe("POST /api/sync/saida-fotos", () => {
  beforeEach(() => {
    h.user = { id: "u-1" };
    h.anexar.mockReset().mockResolvedValue({ status: 200, body: { ok: true, inserted: true } });
  });

  it("valida as 2 fotos (termômetro e caminhão estampada) e repassa com o tipo real", async () => {
    const r = await enviar(form({ saida_id: ID, foto_termometro: jpeg(), foto_caminhao: jpeg() }));
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: true, serverNow: expect.any(String) });
    const [id, fotos] = h.anexar.mock.calls[0];
    expect(id).toBe(ID);
    expect(Object.keys(fotos).sort()).toEqual(["caminhao", "termometro"]);
    expect(fotos).toMatchObject({ termometro: { mime: "image/jpeg" }, caminhao: { mime: "image/jpeg" } });
  });

  it("T-260 (D14): aparelho com fila antiga manda a original — aceita e descartada (não repassa)", async () => {
    const r = await enviar(form({ saida_id: ID, foto_termometro: jpeg(), foto_caminhao: jpeg(), foto_caminhao_original: jpeg() }));
    expect(r.status).toBe(200);
    expect(Object.keys(h.anexar.mock.calls[0][1]).sort()).toEqual(["caminhao", "termometro"]);
  });

  it("foto faltando ou id inválido = 400 permanente sem chamar o módulo", async () => {
    expect((await enviar(form({ saida_id: ID, foto_termometro: jpeg() }))).status).toBe(400);
    expect((await enviar(form({ saida_id: "x", foto_termometro: jpeg(), foto_caminhao: jpeg() }))).status).toBe(400);
    expect(h.anexar).not.toHaveBeenCalled();
  });

  it("sem sessão = 401", async () => {
    h.user = null;
    const r = await enviar(form({ saida_id: ID, foto_termometro: jpeg(), foto_caminhao: jpeg(), foto_caminhao_original: jpeg() }));
    expect(r.status).toBe(401);
  });
});
