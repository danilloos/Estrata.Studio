// @vitest-environment node
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { Worker } from "node:worker_threads";
import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { build } from "vite";

const avisos = vi.hoisted(() => ({ warn: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/logger", () => ({ logger: { warn: avisos.warn, error: vi.fn(), info: vi.fn() } }));

import { COLUNAS_MONITORACAO, cabecalhoDaColuna } from "../colunas";
import { lerArquivo } from "../leitura";
import { lerNoWorker } from "../leitura_worker";

/**
 * O worker de produção é empacotado pelo Next (Turbopack). Aqui o vite faz o mesmo papel: junta `leitura.worker.ts` com os
 * módulos do projeto (alias `@/`) num arquivo que o Node abre. O caminho real do standalone é provado pelo roteiro de tela
 * (e2e/casos/42-monitoracao-pavimento.spec.ts), que importa a planilha pela imagem de produção.
 */
const RAIZ = path.resolve(__dirname, "../../../..");
const SAIDA = path.join(RAIZ, ".next/leitura-worker-teste"); // dentro do app, para o `xlsx` resolver em node_modules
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
      ssr: path.join(RAIZ, "lib/pavimento/monitoracao/leitura.worker.ts"),
      outDir: SAIDA,
      emptyOutDir: true,
      minify: false,
      rollupOptions: { output: { format: "esm", entryFileNames: "leitura.worker.mjs" } },
    },
  });
}, 60_000);

afterAll(() => rmSync(SAIDA, { recursive: true, force: true }));

type Linha = Record<string, string | number | Date | null>;

/** Linha do modelo padrão: um segmento válido da rodovia inventada BR-999. */
function linha(i: number): Linha {
  return {
    rodovia: "BR-999",
    uf: "BA",
    pista: "principal",
    sentido: "crescente",
    faixa: "1",
    km_ini: 10 + i * 0.2,
    km_fim: 10.2 + i * 0.2,
    parametro: "IRI",
    valor: 2.5 + (i % 7) / 10,
    medido_em: new Date(Date.UTC(2026, 2, 10)),
  };
}

async function planilha(linhas: number): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Leituras");
  ws.addRow(COLUNAS_MONITORACAO.map(cabecalhoDaColuna));
  for (let i = 0; i < linhas; i++) ws.addRow(COLUNAS_MONITORACAO.map((c) => linha(i)[c.campo] ?? null));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Maior parada do laço de eventos (ms) enquanto `trabalho` roda. */
async function maiorParada<T>(trabalho: () => Promise<T>): Promise<{ resultado: T; paradaMs: number }> {
  const h = monitorEventLoopDelay({ resolution: 5 });
  h.enable();
  const resultado = await trabalho();
  h.disable();
  return { resultado, paradaMs: h.max / 1e6 };
}

describe("lerNoWorker: mesmo resultado da leitura no processo principal", () => {
  it.each([3, 200])("planilha de %i linhas", async (n) => {
    const bytes = await planilha(n);
    const esperado = await lerArquivo(bytes, "carga.xlsx");
    const doWorker = await lerNoWorker(bytes, "carga.xlsx", { criar: criarWorkerEmpacotado });
    expect(esperado.ok).toBe(true);
    expect(doWorker).toEqual(esperado);
  });

  it("recusas voltam com a mesma frase (arquivo que não é xlsx)", async () => {
    const bytes = Buffer.from("rodovia;uf\nBR-999;BA\n");
    const esperado = await lerArquivo(bytes, "dados.xlsx");
    expect(esperado.ok).toBe(false);
    expect(await lerNoWorker(bytes, "dados.xlsx", { criar: criarWorkerEmpacotado })).toEqual(esperado);
  });
});

describe("lerNoWorker: a thread principal segue respondendo", () => {
  // A produção tem 0,15 CPU e 5.000 linhas já param o laço por 5 a 8 s; aqui a máquina é ~10x mais rápida, então o arquivo
  // é 3x maior (ainda dentro dos limites do xlsx) para a leitura no processo principal parar por centenas de ms.
  it("15.000 linhas: mesmo resultado e parada curta, ao contrário da leitura no processo principal", async () => {
    const bytes = await planilha(15_000);
    const sincrono = await maiorParada(() => lerArquivo(bytes, "carga.xlsx"));
    const noWorker = await maiorParada(() => lerNoWorker(bytes, "carga.xlsx", { criar: criarWorkerEmpacotado }));
    console.info(`maior parada do laço de eventos: processo principal ${sincrono.paradaMs.toFixed(0)} ms, worker ${noWorker.paradaMs.toFixed(0)} ms`);
    expect(sincrono.resultado.ok && sincrono.resultado.leituras.length).toBe(15_000);
    expect(noWorker.resultado).toEqual(sincrono.resultado);
    // Só a comparação: um limite fixo em ms falha em máquina de verificação carregada.
    expect(noWorker.paradaMs).toBeLessThan(sincrono.paradaMs);
  }, 60_000);
});

describe("lerNoWorker: falha do worker vira erro e nunca pendura", () => {
  it("worker que lança exceção ao subir", async () => {
    avisos.warn.mockClear();
    const r = await lerNoWorker(Buffer.from("x"), "a.xlsx", { criar: criarWorkerDe("throw new Error('falha de teste')") });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/Não foi possível ler a planilha/);
    expect(avisos.warn).toHaveBeenCalledTimes(1);
  });

  it("worker que sai sem responder", async () => {
    const r = await lerNoWorker(Buffer.from("x"), "a.xlsx", { criar: criarWorkerDe("process.exit(3)") });
    expect(r.ok).toBe(false);
  });

  it("worker que nunca responde: estoura o tempo e é encerrado", async () => {
    let criado: Worker | undefined;
    const criar = () => (criado = new Worker("setInterval(() => {}, 1000)", { eval: true }));
    const t0 = Date.now();
    const r = await lerNoWorker(Buffer.from("x"), "a.xlsx", { criar, timeoutMs: 300 });
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(r.ok).toBe(false);
    await vi.waitFor(() => expect(criado!.threadId).toBe(-1), { timeout: 3000 });
  });
});
