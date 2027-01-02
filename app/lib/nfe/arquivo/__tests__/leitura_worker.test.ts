// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { Worker } from "node:worker_threads";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { build } from "vite";

const avisos = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: avisos.warn, error: vi.fn(), info: vi.fn() } }));

import { nfeXml } from "@/lib/domain/nfe/__tests__/exemplo";
import { lerArquivoNfe } from "../leitura";
import { lerNoWorker } from "../leitura_worker";
import { pdfDanfe, pdfSoImagem } from "./pdf_exemplo";

/**
 * O worker de produção é empacotado pelo Next (Turbopack). Aqui o vite faz o mesmo papel: junta `leitura.worker.ts` com os
 * módulos do projeto (alias `@/`) num arquivo que o Node abre; `pdfjs-dist` fica de fora do pacote e é aberto de `node_modules`.
 * O caminho real do standalone só se prova com o build e um envio de PDF pela imagem de produção (ver relatório da tarefa).
 */
const RAIZ = path.resolve(__dirname, "../../../..");
const SAIDA = path.join(RAIZ, ".next/leitura-nfe-worker-teste"); // dentro do app, para o `pdfjs-dist` resolver em node_modules
const ARQUIVO_WORKER = path.join(SAIDA, "leitura.worker.mjs");

type Dados = { bytes: Uint8Array; nome: string };
const criarWorkerEmpacotado = (workerData: Dados) => new Worker(ARQUIVO_WORKER, { workerData });
const criarWorkerDe = (codigo: string) => () => new Worker(codigo, { eval: true });

beforeAll(async () => {
  rmSync(SAIDA, { recursive: true, force: true });
  mkdirSync(SAIDA, { recursive: true });
  await build({
    configFile: false,
    logLevel: "silent",
    resolve: {
      alias: [
        { find: /^@\//, replacement: `${RAIZ}/` },
        { find: "server-only", replacement: path.join(RAIZ, "vitest.empty-module.ts") },
      ],
    },
    build: {
      ssr: path.join(RAIZ, "lib/nfe/arquivo/leitura.worker.ts"),
      outDir: SAIDA,
      emptyOutDir: true,
      minify: false,
      rollupOptions: { output: { format: "esm", entryFileNames: "leitura.worker.mjs" } },
    },
  });
}, 60_000);

afterAll(() => rmSync(SAIDA, { recursive: true, force: true }));

describe("lerNoWorker: mesmo resultado da leitura no processo principal", () => {
  it("DANFE em PDF", async () => {
    const bytes = await pdfDanfe();
    const esperado = await lerArquivoNfe(bytes, "nota.pdf");
    expect(esperado.ok && esperado.nota.cabecalho.numero).toBe("1234");
    expect(await lerNoWorker(bytes, "nota.pdf", { criar: criarWorkerEmpacotado })).toEqual(esperado);
  }, 30_000);

  it("PDF só de imagem", async () => {
    const bytes = await pdfSoImagem();
    const esperado = await lerArquivoNfe(bytes, "scan.pdf");
    expect(await lerNoWorker(bytes, "scan.pdf", { criar: criarWorkerEmpacotado })).toEqual(esperado);
  }, 30_000);

  it("XML e arquivo que não serve", async () => {
    const xml = Buffer.from(nfeXml(), "utf8");
    expect(await lerNoWorker(xml, "nota.xml", { criar: criarWorkerEmpacotado })).toEqual(await lerArquivoNfe(xml, "nota.xml"));
    const lixo = Buffer.from("nada a ver");
    const r = await lerNoWorker(lixo, "a.pdf", { criar: criarWorkerEmpacotado });
    expect(r.ok).toBe(false);
    expect(r).toEqual(await lerArquivoNfe(lixo, "a.pdf"));
  }, 30_000);
});

describe("lerNoWorker: falha do worker vira erro e nunca pendura", () => {
  it("worker que lança exceção ao subir", async () => {
    avisos.warn.mockClear();
    const r = await lerNoWorker(Buffer.from("x"), "a.pdf", { criar: criarWorkerDe("throw new Error('falha de teste')") });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.erro).toMatch(/Não foi possível ler o arquivo/);
    expect(avisos.warn).toHaveBeenCalledTimes(1);
  });

  it("worker que sai sem responder", async () => {
    const r = await lerNoWorker(Buffer.from("x"), "a.pdf", { criar: criarWorkerDe("process.exit(3)") });
    expect(r.ok).toBe(false);
  });

  it("worker que nunca responde: estoura o tempo e é encerrado", async () => {
    let criado: Worker | undefined;
    const criar = () => (criado = new Worker("setInterval(() => {}, 1000)", { eval: true }));
    const t0 = Date.now();
    const r = await lerNoWorker(Buffer.from("x"), "a.pdf", { criar, timeoutMs: 300 });
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(r).toEqual({ ok: false, erro: expect.stringMatching(/Não foi possível ler o arquivo/) });
    await vi.waitFor(() => expect(criado!.threadId).toBe(-1), { timeout: 3000 });
  });

  it("worker que trava em laço sem parar: o tempo também estoura", async () => {
    const t0 = Date.now();
    const r = await lerNoWorker(Buffer.from("x"), "a.pdf", { criar: criarWorkerDe("while (true) {}"), timeoutMs: 300 });
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(r.ok).toBe(false);
  });
});
