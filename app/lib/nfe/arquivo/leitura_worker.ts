import "server-only";
import { Worker } from "node:worker_threads";
import { logger } from "@/lib/logger";
import type { LeituraArquivo } from "./leitura";

/** Tempo máximo do worker. Com 0,15 CPU só abrir o pdf.js leva alguns segundos; passou disso, algo travou. */
export const LEITURA_TIMEOUT_MS = 60_000;

const MSG_FALHA = "Não foi possível ler o arquivo agora. Tente de novo; se continuar, avise o suporte.";

interface Opcoes {
  /** Como criar o worker (o teste troca). */
  criar?: (dados: { bytes: Uint8Array; nome: string }) => Worker;
  timeoutMs?: number;
}

/**
 * Lê o arquivo da nota (`lerArquivoNfe`) num worker (uma thread por chamada, sem pool) para o laço de eventos principal
 * continuar respondendo (`/api/health`) e para o tempo ter teto. Nunca fica pendurado: o worker é sempre encerrado, e queda
 * ou estouro de tempo viram `{ ok: false }`.
 *
 * Sob o vitest o `.ts` do worker não abre no Node (alias `@/` e sem extensão): ali, e só ali, a leitura roda no processo
 * principal. O caminho com worker é coberto por `__tests__/leitura_worker.test.ts` (worker empacotado pelo vite).
 */
export async function lerNoWorker(bytes: Buffer, nome: string, { criar, timeoutMs = LEITURA_TIMEOUT_MS }: Opcoes = {}): Promise<LeituraArquivo> {
  if (!criar && process.env.NODE_ENV === "test") return (await import("./leitura")).lerArquivoNfe(bytes, nome);
  const criarWorker = criar ?? criarWorkerPadrao;
  return new Promise((resolve) => {
    let worker: Worker | undefined;
    let fim = false;
    const encerrar = (r: LeituraArquivo, motivo?: unknown) => {
      if (fim) return;
      fim = true;
      clearTimeout(timer);
      if (motivo !== undefined) logger.warn({ motivo: String(motivo) }, "[nfe.arquivo] falha do worker de leitura");
      void worker?.terminate();
      resolve(r);
    };
    const timer = setTimeout(() => encerrar({ ok: false, erro: MSG_FALHA }, `sem resposta em ${timeoutMs} ms`), timeoutMs);
    try {
      worker = criarWorker({ bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), nome });
    } catch (e) {
      encerrar({ ok: false, erro: MSG_FALHA }, e);
      return;
    }
    worker.once("message", (r: LeituraArquivo) => encerrar(r));
    worker.once("error", (e) => encerrar({ ok: false, erro: MSG_FALHA }, e));
    worker.once("exit", (codigo) => encerrar({ ok: false, erro: MSG_FALHA }, `worker saiu com código ${codigo}`));
  });
}

function criarWorkerPadrao(workerData: { bytes: Uint8Array; nome: string }): Worker {
  return new Worker(new URL("./leitura.worker.ts", import.meta.url), { workerData });
}
