/**
 * Storage da fila offline (T-60) — IndexedDB wrapper mínimo.
 *
 * Interface `OfflineStore` permite injeção de implementação em memória nos
 * testes (sem depender de fake-indexeddb) e mantém o wrapper real enxuto
 * (~70 linhas, zero dependências — ADR-002 D4).
 *
 * DB: `pavicycle-offline` v1, object store `queue` keyPath `id`.
 */

import type { OfflineOp } from "./protocol";

const DB_NAME = "pavicycle-offline";
const DB_VERSION = 1;
const STORE = "queue";

export interface OfflineStore {
  /** Todos os ops (ordem de inserção irrelevante — queue.ts ordena). */
  all(): Promise<OfflineOp[]>;
  put(op: OfflineOp): Promise<void>;
  delete(id: string): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Abre (ou cria) o IndexedDB e retorna um OfflineStore.
 * Rejeita se IndexedDB não estiver disponível (SSR/browser antigo) —
 * callers tratam com fila desabilitada.
 */
export function openOfflineStore(): Promise<OfflineStore> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB indisponível"));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      resolve({
        all: () => tx(db, "readonly").then((store) => req(store.getAll())),
        put: (op) =>
          tx(db, "readwrite").then((store) => req(store.put(op))).then(() => undefined),
        delete: (id) =>
          tx(db, "readwrite").then((store) => req(store.delete(id))).then(() => undefined),
        clear: () =>
          tx(db, "readwrite").then((store) => req(store.clear())).then(() => undefined),
      });
    };
    request.onerror = () => reject(request.error ?? new Error("IndexedDB erro"));
  });
}

function tx(db: IDBDatabase, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const store = transaction.objectStore(STORE);
    transaction.oncomplete = () => undefined;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
    resolve(store);
  });
}

function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Implementação em memória (testes unitários — queue.test/sync.test).
 */
export function createMemoryStore(initial: OfflineOp[] = []): OfflineStore {
  const map = new Map<string, OfflineOp>(initial.map((op) => [op.id, op]));
  return {
    async all() {
      return [...map.values()];
    },
    async put(op) {
      map.set(op.id, op);
    },
    async delete(id) {
      map.delete(id);
    },
    async clear() {
      map.clear();
    },
  };
}

// ----------------------------------------------------------------------------
// Limpeza total (logout — ADR-002 D5)
// ----------------------------------------------------------------------------

/**
 * Limpa TODO o dado offline do usuário: fila IndexedDB + caches do service
 * worker (páginas cacheadas contêm dado da obra). Chamado pelo call-site de
 * `logoutAction` ANTES do signOut. SW permanece registrado (re-login reusa).
 */
export async function clearOfflineData(): Promise<void> {
  try {
    const store = await openOfflineStore();
    await store.clear();
  } catch {
    // IndexedDB indisponível — nada a limpar.
  }
  await limparCachesOffline();
}

/**
 * T-214 B-02 — logout por INATIVIDADE: não apaga o que não foi enviado. Ops
 * carimbadas com origem ficam (só a mesma pessoa, na mesma obra, as envia —
 * B-01); op antiga sem origem sai, porque outra pessoa poderia enviá-la como
 * se fosse dela. Os caches de página (dado da obra) saem sempre.
 */
export async function limparAoExpirarSessao(store?: OfflineStore): Promise<void> {
  try {
    const s = store ?? (await openOfflineStore());
    for (const op of await s.all()) {
      if (!op.origem) await s.delete(op.id);
    }
  } catch {
    // IndexedDB indisponível — nada a limpar.
  }
  await limparCachesOffline();
}

/** Caches do service worker (páginas cacheadas contêm dado da obra). */
export async function limparCachesOffline(): Promise<void> {
  try {
    if (typeof caches !== "undefined") {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("pavicycle-"))
          .map((k) => caches.delete(k))
      );
    }
  } catch {
    // Cache API indisponível — nada a limpar.
  }
}
