import "server-only";
import { Worker } from "node:worker_threads";
import { logger } from "@/lib/logger";
import type { LeituraArquivo } from "./leitura";

/** Tempo máximo do worker. Com 0,15 CPU só abrir o pdf.js leva alguns segundos; passou disso, algo travou. */
export const LEITURA_TIMEOUT_MS = 60_000;

const MSG_FALHA = "Não foi possível ler o arquivo agora. Tente de novo; se continuar, avise o suporte.";

/** Leituras ao mesmo tempo neste processo. A terceira espera na fila (a instância é pequena: 0,15 CPU). */
export const LEITURAS_SIMULTANEAS = 2;
/** Espera máxima na fila. O limite de `LEITURA_TIMEOUT_MS` só conta a partir do início da leitura. */
export const ESPERA_FILA_MS = 60_000;

/**
 * Teto de memória da thread de leitura: um PDF malicioso que descomprime muito estoura o heap da thread, não o do processo.
 * O 256 MB é estimativa (não medida contra uma nota real grande); ajustar se uma leitura legítima estourar.
 */
export const LIMITES_WORKER = { maxOldGenerationSizeMb: 256 } as const;

interface Opcoes {
  /** Como criar o worker (o teste troca). */
  criar?: (dados: { bytes: Uint8Array; nome: string }) => Worker;
  timeoutMs?: number;
  /** Espera máxima na fila (o teste troca). */
  esperaFilaMs?: number;
}

// Vaga de leitura: contador e fila do processo. Quem sai passa a vaga direto para o próximo da fila.
let ativas = 0;
const fila: Array<() => void> = [];

function pegarVaga(esperaMs: number): Promise<boolean> {
  if (ativas < LEITURAS_SIMULTANEAS) {
    ativas++;
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const entrada = () => {
      clearTimeout(t);
      resolve(true);
    };
    const t = setTimeout(() => {
      const i = fila.indexOf(entrada);
      if (i >= 0) fila.splice(i, 1);
      resolve(false);
    }, esperaMs);
    fila.push(entrada);
  });
}

function soltarVaga(): void {
  const prox = fila.shift();
  if (prox) prox();
  else ativas--;
}

/**
 * Lê o arquivo da nota (`lerArquivoNfe`) num worker (uma thread por chamada, sem pool) para o laço de eventos principal
 * continuar respondendo (`/api/health`) e para o tempo ter teto. Nunca fica pendurado: o worker é sempre encerrado, e queda
 * ou estouro de tempo viram `{ ok: false }`.
 *
 * Sob o vitest o `.ts` do worker não abre no Node (alias `@/` e sem extensão): ali, e só ali, a leitura roda no processo
 * principal. O caminho com worker é coberto por `__tests__/leitura_worker.test.ts` (worker empacotado pelo vite).
 */
export async function lerNoWorker(
  bytes: Buffer,
  nome: string,
  { criar, timeoutMs = LEITURA_TIMEOUT_MS, esperaFilaMs = ESPERA_FILA_MS }: Opcoes = {},
): Promise<LeituraArquivo> {
  if (!criar && process.env.NODE_ENV === "test") return (await import("./leitura")).lerArquivoNfe(bytes, nome);
  const criarWorker = criar ?? criarWorkerPadrao;
  if (!(await pegarVaga(esperaFilaMs))) {
    logger.warn({ motivo: `fila de leitura cheia por ${esperaFilaMs} ms` }, "[nfe.arquivo] falha do worker de leitura");
    return { ok: false, erro: MSG_FALHA };
  }
  return new Promise((resolve) => {
    let worker: Worker | undefined;
    let fim = false;
    const encerrar = (r: LeituraArquivo, motivo?: unknown) => {
      if (fim) return;
      fim = true;
      clearTimeout(timer);
      if (motivo !== undefined) logger.warn({ motivo: String(motivo) }, "[nfe.arquivo] falha do worker de leitura");
      // A vaga só volta depois que a thread acabou de fato: o teto vale para threads vivas, não para respostas dadas.
      if (worker) void worker.terminate().then(soltarVaga, soltarVaga);
      else soltarVaga();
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
  return new Worker(new URL("./leitura.worker.ts", import.meta.url), { workerData, resourceLimits: { ...LIMITES_WORKER } });
}
