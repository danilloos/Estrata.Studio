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

  it("enviar manda o registro com o token e devolve o código e os avisos", async () => {
    const op = { kind: "testemunho_concluir", sondagemId: "x", extraidoEm: "2026-12-30T12:00:00.000Z" } as const;
    buscar.mockResolvedValueOnce(json({ ok: true, sondagemId: "x", codigo: "AM-000007", avisos: ["fora da faixa"], serverNow: "2026-12-30T12:00:00.000Z" }));
    expect(await api.enviar(op, "tok")).toEqual({ ok: true, codigo: "AM-000007", avisos: ["fora da faixa"] });
    const [url, init] = buscar.mock.calls[0]!;
    expect(url).toBe("https://site.exemplo.invalid/api/movel/sync");
    expect(JSON.parse(String(init?.body))).toEqual(op);

    buscar.mockResolvedValueOnce(json({ ok: true, applied: true }));
    expect(await api.enviar(op, "tok")).toEqual({ ok: true, avisos: [] });
    buscar.mockResolvedValueOnce(json({ ok: false, code: "aguardando", error: "Falta a foto." }, 409));
    expect(await api.enviar(op, "tok")).toMatchObject({ ok: false, codigo: "aguardando", erro: "Falta a foto." });
  });

  it("a foto vai como arquivo, com mais tempo de espera e sem dizer que é JSON", async () => {
    vi.useFakeTimers();
    const foto = { kind: "foto", id: "f", sondagemId: "x", tipo: "foto", uri: "file:///fotos/f.jpg" } as const;
    buscar.mockResolvedValueOnce(json({ ok: true, sondagemId: "x", inserted: true }));
    expect(await api.enviar(foto, "tok")).toEqual({ ok: true, avisos: [] });
    const [url, init] = buscar.mock.calls[0]!;
    expect(url).toBe("https://site.exemplo.invalid/api/movel/foto");
    // Aqui é o FormData do Node; o tipo do React Native não tem leitura.
    const corpo = init?.body as unknown as { get(k: string): unknown; has(k: string): boolean };
    expect(["id", "sondagemId", "tipo"].map((k) => corpo.get(k))).toEqual(["f", "x", "foto"]);
    expect(corpo.has("foto")).toBe(true);
    const cabecalho = new Headers(init?.headers);
    expect(cabecalho.has("content-type")).toBe(false);
    expect(cabecalho.get("authorization")).toBe("Bearer tok");

    buscar.mockImplementation(
      (_u, i) => new Promise((_ok, nao) => i?.signal?.addEventListener("abort", () => nao(new Error("abortado")))),
    );
    let fim: unknown = null;
    void api.enviar(foto, "tok").then((r) => (fim = r));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fim).toBeNull();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(fim).toMatchObject({ codigo: "rede" });
  });

  it("pacote manda o token no cabeçalho; sair nunca falha", async () => {
    buscar.mockRejectedValue(new Error("x"));
    await api.pacote("tok");
    expect(new Headers(buscar.mock.calls[0]![1]?.headers).get("authorization")).toBe("Bearer tok");
    await expect(api.sair("tok")).resolves.toBeUndefined();
  });
});
