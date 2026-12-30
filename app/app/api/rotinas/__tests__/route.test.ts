import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ resposta: {} as unknown, consultas: 0 }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn() } }));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => async () => {
    m.consultas += 1;
    if (m.resposta instanceof Error) throw m.resposta;
    return [{ r: m.resposta }];
  },
}));

async function chamar(vezes = 1) {
  vi.resetModules();
  const { GET } = await import("../route");
  let res = await GET();
  for (let i = 1; i < vezes; i++) res = await GET();
  return { status: res.status, corpo: await res.json(), cache: res.headers.get("Cache-Control") };
}

beforeEach(() => {
  m.consultas = 0;
});

it("rotina em dia: 200", async () => {
  m.resposta = { aviso_prazo_nc: "ok" };
  expect(await chamar()).toEqual({ status: 200, corpo: { ok: true, aviso_prazo_nc: "ok" }, cache: "no-store" });
});

it.each(["parada", "com_falha"])("rotina %s: 503 com o motivo", async (situacao) => {
  m.resposta = { aviso_prazo_nc: situacao };
  expect(await chamar()).toMatchObject({ status: 503, corpo: { ok: false, aviso_prazo_nc: situacao } });
});

it("uma rotina em dia e outra parada: 503", async () => {
  m.resposta = { aviso_prazo_nc: "ok", resumo_semanal_nc: "ok", guarda_carga: "parada" };
  expect(await chamar()).toMatchObject({ status: 503, corpo: { ok: false, aviso_prazo_nc: "ok", resumo_semanal_nc: "ok", guarda_carga: "parada" } });
});

it("banco fora: 503 sem detalhe do erro", async () => {
  m.resposta = new Error("senha errada em host x");
  expect(await chamar()).toMatchObject({ status: 503, corpo: { ok: false } });
  expect(JSON.stringify((await chamar()).corpo)).toBe('{"ok":false}');
});

it("chamadas seguidas fazem uma consulta só", async () => {
  m.resposta = { aviso_prazo_nc: "ok" };
  await chamar(5);
  expect(m.consultas).toBe(1);
});
