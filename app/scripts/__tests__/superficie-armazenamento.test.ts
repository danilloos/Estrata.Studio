import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abrirArmazenamentoS3 } from "../superficie-armazenamento";

// Tudo fictício: endpoint, bucket e chaves de teste; o `fetch` do Node é trocado por um falso.
const ENV = {
  STORAGE_S3_ENDPOINT: "http://armazenamento.invalido",
  STORAGE_S3_BUCKET: "balde",
  STORAGE_S3_ACCESS_KEY_ID: "chave-falsa",
  STORAGE_S3_SECRET_ACCESS_KEY: "segredo-falso",
} as unknown as NodeJS.ProcessEnv;
const CHAVE = "superficies/c/s/abc.xml.gz";

let pasta = "";
let arquivo = "";
let pedidos: { metodo: string; url: string; cabecalhos: Headers }[] = [];
let respostas: Response[] = [];

beforeEach(() => {
  pasta = mkdtempSync(join(tmpdir(), "superficie-teste-arm-"));
  arquivo = join(pasta, "x.gz");
  writeFileSync(arquivo, Buffer.from("corpo fictício"));
  pedidos = [];
  respostas = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (entrada: unknown, init?: RequestInit) => {
      const req = entrada instanceof Request ? entrada : null;
      pedidos.push({ metodo: init?.method ?? req?.method ?? "GET", url: String(req?.url ?? entrada), cabecalhos: new Headers(init?.headers ?? req?.headers) });
      return respostas.shift() ?? new Response(null, { status: 200 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(pasta, { recursive: true, force: true });
});

describe("armazenamento S3: cabecalho (HEAD)", () => {
  it("pede o resumo (x-amz-checksum-mode) e devolve tamanho e resumo sha256", async () => {
    respostas.push(new Response(null, { status: 200, headers: { "content-length": "123", "x-amz-checksum-sha256": "QUJD" } }));
    const r = await abrirArmazenamentoS3(ENV).cabecalho(CHAVE);
    expect(r).toEqual({ tamanho: 123, sha256Base64: "QUJD" });
    expect(pedidos[0].metodo).toBe("HEAD");
    expect(pedidos[0].cabecalhos.get("x-amz-checksum-mode")).toBe("ENABLED");
  });

  it("objeto sem resumo: sha256Base64 nulo; objeto que não existe: null", async () => {
    respostas.push(new Response(null, { status: 200, headers: { "content-length": "5" } }), new Response(null, { status: 404 }));
    const a = abrirArmazenamentoS3(ENV);
    expect(await a.cabecalho(CHAVE)).toEqual({ tamanho: 5, sha256Base64: null });
    expect(await a.cabecalho(CHAVE)).toBeNull();
  });

  it("429 e 5xx sobem com código HTTP_<status> (o comando repete)", async () => {
    respostas.push(new Response(null, { status: 503 }), new Response(null, { status: 429 }), new Response(null, { status: 403 }));
    const a = abrirArmazenamentoS3(ENV);
    await expect(a.cabecalho(CHAVE)).rejects.toMatchObject({ code: "HTTP_503" });
    await expect(a.cabecalho(CHAVE)).rejects.toMatchObject({ code: "HTTP_429" });
    await expect(a.cabecalho(CHAVE)).rejects.toMatchObject({ code: "HTTP_403" });
  });
});

describe("armazenamento S3: enviar (PUT)", () => {
  it("manda o resumo sha256 do corpo e If-None-Match: * (não sobrescreve)", async () => {
    await abrirArmazenamentoS3(ENV).enviar(CHAVE, arquivo, "UkVTVU1P");
    expect(pedidos[0].metodo).toBe("PUT");
    expect(pedidos[0].cabecalhos.get("x-amz-checksum-sha256")).toBe("UkVTVU1P");
    expect(pedidos[0].cabecalhos.get("if-none-match")).toBe("*");
  });

  it("412 (o objeto apareceu no meio): não é erro; a conferência do HEAD decide", async () => {
    respostas.push(new Response(null, { status: 412 }));
    await expect(abrirArmazenamentoS3(ENV).enviar(CHAVE, arquivo, "UkVTVU1P")).resolves.toBeUndefined();
  });

  it("503 e 429 sobem com código HTTP_<status>; 403 sobe sem repetição", async () => {
    respostas.push(new Response(null, { status: 503 }), new Response(null, { status: 429 }), new Response(null, { status: 403 }));
    const a = abrirArmazenamentoS3(ENV);
    await expect(a.enviar(CHAVE, arquivo, "x")).rejects.toMatchObject({ code: "HTTP_503" });
    await expect(a.enviar(CHAVE, arquivo, "x")).rejects.toMatchObject({ code: "HTTP_429" });
    await expect(a.enviar(CHAVE, arquivo, "x")).rejects.toMatchObject({ code: "HTTP_403" });
  });
});
