import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { criarApi } from "../api";

const buscar = vi.fn<typeof fetch>();
const api = criarApi("https://site.exemplo.invalid", buscar);
const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });

beforeEach(() => {
  buscar.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("chamadas ao site", () => {
  it("entrar manda e-mail e senha e devolve o token", async () => {
    buscar.mockResolvedValue(json({ ok: true, token: "tok", serverNow: "2026-12-30T12:00:00.000Z" }));
    expect(await api.entrar("a@exemplo.invalid", "s")).toEqual({ ok: true, token: "tok" });
    const [url, init] = buscar.mock.calls[0]!;
    expect(url).toBe("https://site.exemplo.invalid/api/movel/entrar");
    expect(JSON.parse(String(init?.body))).toEqual({ email: "a@exemplo.invalid", senha: "s" });
    expect(init?.credentials).toBe("omit");
  });

  it("repassa a frase, o código e a espera que o site mandou", async () => {
    buscar.mockResolvedValue(json({ ok: false, code: "unauthorized", error: "E-mail ou senha incorretos.", esperaS: 15 }, 401));
    expect(await api.entrar("a@exemplo.invalid", "s")).toEqual({
      ok: false,
      codigo: "unauthorized",
      erro: "E-mail ou senha incorretos.",
      esperaS: 15,
    });
  });

  it("sem rede e sem resposta a tempo viram falha de rede", async () => {
    buscar.mockRejectedValue(new TypeError("Network request failed"));
    expect(await api.pacote("tok")).toMatchObject({ ok: false, codigo: "rede" });

    vi.useFakeTimers();
    buscar.mockImplementation(
      (_u, init) => new Promise((_ok, nao) => init?.signal?.addEventListener("abort", () => nao(new Error("abortado")))),
    );
    const p = api.pacote("tok");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await p).toMatchObject({ ok: false, codigo: "rede" });
  });

  it("resposta que não é do sistema (página de aviso, forma errada) não passa por dado", async () => {
    buscar.mockResolvedValue(new Response("<html>", { status: 200 }));
    expect(await api.pacote("tok")).toMatchObject({ ok: false, codigo: "server_error" });
    buscar.mockResolvedValue(json({ ok: true, concessoes: [] }));
    expect(await api.pacote("tok")).toMatchObject({ ok: false, codigo: "server_error" });
  });

  it("pacote manda o token no cabeçalho; sair nunca falha", async () => {
    buscar.mockRejectedValue(new Error("x"));
    await api.pacote("tok");
    expect(new Headers(buscar.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer tok");
    await expect(api.sair("tok")).resolves.toBeUndefined();
  });
});
