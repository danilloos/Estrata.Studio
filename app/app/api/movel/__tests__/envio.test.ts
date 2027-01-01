// @vitest-environment node
/** Rotas de envio do aplicativo de campo: o que é barrado antes de gravar. A gravação está em `lib/campo/__tests__/envio.test.ts`. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ origem: true, sessao: true, aceite: true, aplicar: vi.fn(), guardar: vi.fn(), momentos: [] as unknown[] }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/http/origem", () => ({ recusarOrigemInvalida: () => (m.origem ? null : new Response(null, { status: 403 })) }));
vi.mock("@/lib/supabase-server", () => ({
  comMomentoDoRegistro: (iso: string | undefined, fazer: () => Promise<unknown>) => (m.momentos.push(iso), fazer()),
}));
vi.mock("@/lib/campo/envio", () => ({ aplicarOpCampo: m.aplicar, guardarFotoCampo: m.guardar }));
vi.mock("@/lib/campo/sessao_movel", () => {
  const responderMovel = (corpo: unknown, status = 200) => Response.json(corpo, { status });
  const erroMovel = (status: number, code: string, error: string) => responderMovel({ ok: false, code, error }, status);
  return {
    responderMovel,
    erroMovel,
    faltaAceite: async () => (m.aceite ? null : erroMovel(403, "aceite", "x")),
    comSessaoMovel: async (_r: Request, f: (u: { id: string }) => Promise<Response>) => (m.sessao ? f({ id: "u1" }) : erroMovel(401, "unauthorized", "x")),
  };
});

import { POST as foto } from "../foto/route";
import { POST as sync } from "../sync/route";

const G = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const URL_BASE = "https://app.exemplo.invalid/api/movel";
const OP = { kind: "testemunho_concluir", sondagemId: G(5), extraidoEm: "2026-12-26T12:00:00.000Z" };
const pedirSync = (corpo: unknown) => sync(new Request(`${URL_BASE}/sync`, { method: "POST", body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) }));
function pedirFoto(campos: Record<string, string | File>, cab?: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.set(k, v);
  return foto(new Request(`${URL_BASE}/foto`, { method: "POST", body: fd, headers: cab }));
}
const FOTO = { id: G(9), sondagemId: G(5), tipo: "foto", foto: new File(["x"], "a.png") };

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(m, { origem: true, sessao: true, aceite: true });
  m.aplicar.mockResolvedValue({ status: 409, corpo: { ok: false, code: "aguardando", error: "x" } });
  m.guardar.mockResolvedValue({ status: 200, corpo: { ok: true, inserted: true } });
});

describe("POST /api/movel/sync e /api/movel/foto", () => {
  it("repassa o registro válido e devolve o status da gravação", async () => {
    const r = await pedirSync(OP);
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ code: "aguardando" });
    expect(m.aplicar).toHaveBeenCalledWith(OP);
    expect((await pedirFoto(FOTO)).status).toBe(200);
    expect(m.guardar).toHaveBeenCalledWith({ id: G(9), sondagemId: G(5), tipo: "foto" }, expect.any(File));
  });

  it.each([
    ["origem de outro site", { origem: false }, 403],
    ["sem sessão", { sessao: false }, 401],
    ["sem aceite da política", { aceite: false }, 403],
  ])("%s: não grava", async (_n, estado, status) => {
    Object.assign(m, estado);
    expect((await pedirSync(OP)).status).toBe(status);
    expect((await pedirFoto(FOTO)).status).toBe(status);
    expect(m.aplicar).not.toHaveBeenCalled();
    expect(m.guardar).not.toHaveBeenCalled();
  });

  it("corpo que não é JSON, operação desconhecida e corpo grande demais", async () => {
    expect((await pedirSync("{")).status).toBe(400);
    expect((await pedirSync({ ...OP, kind: "janela_concluir" })).status).toBe(400);
    expect((await pedirSync({ ...OP, sobra: "x".repeat(200_000) })).status).toBe(413);
    expect(m.aplicar).not.toHaveBeenCalled();
  });

  it("foto sem arquivo, com tipo desconhecido ou grande demais", async () => {
    const { foto: _f, ...semArquivo } = FOTO;
    expect((await pedirFoto(semArquivo)).status).toBe(400);
    expect((await pedirFoto({ ...FOTO, tipo: "boletim_pdf" })).status).toBe(400);
    expect((await pedirFoto(FOTO, { "content-length": "99999999" })).status).toBe(413);
    expect(m.guardar).not.toHaveBeenCalled();
  });
});

describe("0263: hora do lançamento feito sem internet", () => {
  it("a hora do aparelho acompanha a gravação; registro sem hora passa", async () => {
    m.momentos.length = 0;
    await pedirSync(OP);
    expect(m.momentos).toEqual([undefined]);
    await pedirSync({
      kind: "ficha_dados", fichaId: G(1), registradoEm: "2026-12-25T12:00:00.000Z", codigoProvisorio: "F-1", obraId: G(2), feCode: "FE04", atributos: {}, resultadoBruto: {},
    });
    expect(m.momentos.at(-1)).toBe("2026-12-25T12:00:00.000Z");
  });
});
