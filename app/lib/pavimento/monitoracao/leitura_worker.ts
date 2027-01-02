import "server-only";
import { Worker } from "node:worker_threads";
import { logger } from "@/lib/logger";
import type { Leitura } from "./leitura";

/** Tempo máximo do worker. Com 0,15 CPU um xlsx de 5.000 linhas leva ~10 s; passou disso, algo travou. */
export const LEITURA_TIMEOUT_MS = 120_000;

const MSG_FALHA = "Não foi possível ler a planilha agora. Tente de novo; se continuar, avise o suporte.";

interface Opcoes {
  /** Como criar o worker (o teste troca). */
  criar?: (dados: { bytes: Uint8Array; nome: string }) => Worker;
  timeoutMs?: number;
}

/**
 * Lê o arquivo num worker (uma thread por chamada, sem pool) para o laço de eventos principal continuar respondendo
 * (`/api/health`). Nunca fica pendurado: o worker é sempre encerrado, e queda ou estouro de tempo viram `{ ok: false }`.
 *
 * Sob o vitest o `.ts` do worker não abre no Node (alias `@/` e sem extensão): ali, e só ali, a leitura roda no processo
 * principal. O caminho com worker é coberto por `__tests__/leitura_worker.test.ts` (worker empacotado pelo vite) e, na imagem
 * de produção, pelo roteiro de tela `e2e/casos/42-monitoracao-pavimento.spec.ts`.
 */
export async function lerNoWorker(bytes: Buffer, nome: string, { criar, timeoutMs = LEITURA_TIMEOUT_MS }: Opcoes = {}): Promise<Leitura> {
  if (!criar && process.env.NODE_ENV === "test") return (await import("./leitura")).lerArquivo(bytes, nome);
  const criarWorker = criar ?? criarWorkerPadrao;
  return new Promise((resolve) => {
    let worker: Worker | undefined;
    let fim = false;
    const encerrar = (r: Leitura, motivo?: unknown) => {
      if (fim) return;
      fim = true;
      clearTimeout(timer);
      if (motivo !== undefined) logger.warn({ motivo: String(motivo) }, "[pavimento.importar] falha do worker de leitura");
      void worker?.terminate();
      resolve(r);
    };
    const timer = setTimeout(() => encerrar({ ok: false, error: MSG_FALHA }, `sem resposta em ${timeoutMs} ms`), timeoutMs);
    try {
      worker = criarWorker({ bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), nome });
    } catch (e) {
      encerrar({ ok: false, error: MSG_FALHA }, e);
      return;
    }
    worker.once("message", (r: Leitura) => {
      if (!r.ok && r.aviso) logger.warn({ motivo: r.aviso.motivo }, r.aviso.mensagem);
      encerrar(r);
    });
    worker.once("error", (e) => encerrar({ ok: false, error: MSG_FALHA }, e));
    worker.once("exit", (codigo) => encerrar({ ok: false, error: MSG_FALHA }, `worker saiu com código ${codigo}`));
  });
}

function criarWorkerPadrao(workerData: { bytes: Uint8Array; nome: string }): Worker {
  return new Worker(new URL("./leitura.worker.ts", import.meta.url), { workerData });
}
