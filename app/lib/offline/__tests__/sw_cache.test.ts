/**
 * T-214 C-10 + item 14 — service worker (public/sw.js).
 *
 * O SW é script puro (sem módulo): roda-se o arquivo num escopo simulado.
 * Cobre: limpeza do cache de páginas por mensagem, não cachear /login e o
 * fim do aviso manual de atualização (skipWaiting automático no install).
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Handler = (event: Record<string, unknown>) => void;

function carregarSw() {
  const handlers: Record<string, Handler> = {};
  const abertos = new Map<string, { put: ReturnType<typeof vi.fn>; match: ReturnType<typeof vi.fn> }>();
  const apagados: string[] = [];
  const cachesFake = {
    open: vi.fn(async (nome: string) => {
      if (!abertos.has(nome)) {
        abertos.set(nome, { put: vi.fn(), match: vi.fn(async () => undefined) });
      }
      return abertos.get(nome)!;
    }),
    delete: vi.fn(async (nome: string) => {
      apagados.push(nome);
      return true;
    }),
    keys: vi.fn(async () => []),
    match: vi.fn(async () => undefined),
  };
  const self = {
    addEventListener: (tipo: string, fn: Handler) => {
      handlers[tipo] = fn;
    },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn() },
    location: { origin: "https://app.test" },
  };
  const src = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
  new Function("self", "caches", "fetch", src)(self, cachesFake, vi.fn());
  return { handlers, abertos, apagados, self };
}

describe("sw.js — cache de páginas autenticadas (C-10)", () => {
  it("mensagem LIMPAR_CACHE apaga o cache de navegação e preserva o estático", async () => {
    const { handlers, apagados } = carregarSw();
    let espera: Promise<unknown> = Promise.resolve();
    handlers.message({
      data: { type: "LIMPAR_CACHE" },
      waitUntil: (p: Promise<unknown>) => {
        espera = p;
      },
    });
    await espera;
    expect(apagados).toEqual(["pavicycle-nav-v1"]);
  });

  it("não cacheia a própria página /login", async () => {
    const { handlers, abertos } = carregarSw();
    const resposta = {
      status: 200,
      redirected: false,
      url: "https://app.test/login?next=%2Fhome",
      clone: () => resposta,
    };
    vi.stubGlobal("fetch", vi.fn(async () => resposta));
    // fetch é resolvido do escopo do Function: reexecuta com o stub.
    const handlers2: Record<string, Handler> = {};
    const nav = { put: vi.fn(), match: vi.fn(async () => undefined) };
    const src = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
    new Function("self", "caches", "fetch", src)(
      {
        addEventListener: (t: string, f: Handler) => {
          handlers2[t] = f;
        },
        skipWaiting: vi.fn(),
        clients: { claim: vi.fn() },
        location: { origin: "https://app.test" },
      },
      { open: async () => nav, match: async () => undefined, keys: async () => [], delete: async () => true },
      async () => resposta,
    );
    let resp: Promise<unknown> = Promise.resolve();
    handlers2.fetch({
      request: {
        method: "GET",
        url: "https://app.test/login?next=%2Fhome",
        mode: "navigate",
        headers: { get: () => null },
      },
      respondWith: (p: Promise<unknown>) => {
        resp = p;
      },
    });
    await resp;
    expect(nav.put).not.toHaveBeenCalled();
    expect(abertos.size).toBe(0);
    void handlers;
    vi.unstubAllGlobals();
  });

  it.each([
    [["/saidas"], "https://app.test/saidas"],
    [["/descarga", "/home"], "https://app.test/home"],
    [[], "offline"],
  ])("abrir o aplicativo (/) sem sinal com %j guardado leva a %s", async (guardadas, destino) => {
    const handlers: Record<string, Handler> = {};
    const nav = { put: vi.fn(), match: vi.fn(async (r: unknown) => (guardadas.includes(r as never) ? "pagina" : undefined)) };
    const src = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
    new Function("self", "caches", "fetch", "Response", src)(
      { addEventListener: (t: string, f: Handler) => { handlers[t] = f; }, skipWaiting: vi.fn(), clients: { claim: vi.fn() }, location: { origin: "https://app.test" } },
      { open: async () => nav, match: async () => "offline", keys: async () => [], delete: async () => true },
      async () => { throw new Error("sem rede"); },
      { redirect: (u: URL | string) => String(u) },
    );
    let resp: Promise<unknown> = Promise.resolve();
    handlers.fetch({
      request: { method: "GET", url: "https://app.test/", mode: "navigate", headers: { get: () => null } },
      respondWith: (p: Promise<unknown>) => { resp = p; },
    });
    expect(await resp).toBe(destino);
  });

  it("T-250.5: GUARDAR_PAGINAS atualiza a cópia local das telas de saída (só /saidas, só 200 sem redirect)", async () => {
    const nav = { put: vi.fn(), match: vi.fn(async () => undefined) };
    const handlers2: Record<string, Handler> = {};
    const respostas: Record<string, { status: number; redirected: boolean; clone: () => unknown }> = {
      "/saidas?usina=u&lote=a": { status: 200, redirected: false, clone: () => "copia-a" },
      "/saidas?usina=u&lote=b": { status: 200, redirected: true, clone: () => "copia-b" },
    };
    const buscados: string[] = [];
    const src = readFileSync(join(process.cwd(), "public", "sw.js"), "utf8");
    new Function("self", "caches", "fetch", src)(
      {
        addEventListener: (t: string, f: Handler) => {
          handlers2[t] = f;
        },
        skipWaiting: vi.fn(),
        clients: { claim: vi.fn() },
        location: { origin: "https://app.test" },
      },
      { open: async () => nav, match: async () => undefined, keys: async () => [], delete: async () => true },
      async (u: string) => {
        buscados.push(u);
        return respostas[u] ?? { status: 404, redirected: false, clone: () => null };
      },
    );
    let espera: Promise<unknown> = Promise.resolve();
    handlers2.message({
      data: { type: "GUARDAR_PAGINAS", urls: ["/saidas?usina=u&lote=a", "/saidas?usina=u&lote=b", "/admin", "https://outro.test/saidas"] },
      waitUntil: (p: Promise<unknown>) => {
        espera = p;
      },
    });
    await espera;
    expect(buscados).toEqual(["/saidas?usina=u&lote=a", "/saidas?usina=u&lote=b"]);
    expect(nav.put).toHaveBeenCalledTimes(1);
    expect(nav.put.mock.calls[0][1]).toBe("copia-a");
  });

  it("atualização é automática: sem handler SKIP_WAITING (código morto removido)", () => {
    const { handlers, self } = carregarSw();
    handlers.message({ data: { type: "SKIP_WAITING" }, waitUntil: () => undefined });
    expect(self.skipWaiting).not.toHaveBeenCalled();
  });
});
