/**
 * T-214 C-12 — teto de corpo por stream. `Content-Length` sozinho não basta:
 * upload chunked não declara tamanho e o `request.json()` carregaria tudo.
 */
import { describe, it, expect } from "vitest";
import { lerJsonLimitado } from "../corpo";

function streamDe(pedacos: Uint8Array[], contados?: { n: number }): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (i >= pedacos.length) {
        controller.close();
        return;
      }
      if (contados) contados.n += 1;
      controller.enqueue(pedacos[i++]);
    },
  });
}

function req(corpo: ReadableStream<Uint8Array> | string, headers: Record<string, string> = {}) {
  return new Request("http://localhost/x", {
    method: "POST",
    body: corpo,
    headers,
    // @ts-expect-error — exigido pelo Node para body em stream
    duplex: "half",
  });
}

const enc = new TextEncoder();

describe("lerJsonLimitado", () => {
  it("devolve o JSON quando cabe no teto", async () => {
    const r = await lerJsonLimitado(req(JSON.stringify({ a: 1 })), 1024);
    expect(r).toEqual({ ok: true, corpo: { a: 1 } });
  });

  it("413 pelo Content-Length declarado acima do teto", async () => {
    const r = await lerJsonLimitado(req("{}", { "content-length": "99999" }), 1024);
    expect(r).toMatchObject({ ok: false, status: 413 });
  });

  it("413 em upload chunked (sem Content-Length) que passa do teto", async () => {
    const pedaco = enc.encode("x".repeat(600));
    const r = await lerJsonLimitado(req(streamDe([pedaco, pedaco, pedaco])), 1000);
    expect(r).toMatchObject({ ok: false, status: 413 });
  });

  it("aborta a leitura assim que passa do teto (não lê o resto)", async () => {
    const contados = { n: 0 };
    const pedaco = enc.encode("x".repeat(600));
    const r = await lerJsonLimitado(
      req(streamDe(Array.from({ length: 50 }, () => pedaco), contados)),
      1000
    );
    expect(r).toMatchObject({ ok: false, status: 413 });
    expect(contados.n).toBeLessThan(10);
  });

  it("400 quando o corpo não é JSON", async () => {
    const r = await lerJsonLimitado(req("não é json"), 1024);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });

  it("400 quando o corpo é vazio", async () => {
    const r = await lerJsonLimitado(new Request("http://localhost/x", { method: "POST" }), 1024);
    expect(r).toMatchObject({ ok: false, status: 400 });
  });
});
