"use client";

/**
 * Hook da fila offline (T-60) — estado reativo para o ConnectivityPortal
 * e para os form panels (botão "salvar offline" etc.).
 *
 * Gatilhos de refresh: evento customizado da fila (enqueue/mark), evento
 * online/offline do browser, visibilitychange. Gatilhos de FLUSH: online,
 * visibility (se online), interval 60s quando há pendentes.
 *
 * O drain é single-flight (ref `draining`) — múltiplos gatilhos simultâneos
 * não duplicam POSTs (a idempotência server-side cobriria mesmo se
 * duplicasse — ADR-002 D2).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { OfflineOp } from "./protocol";
import type { OfflineStore } from "./db";
import { openOfflineStore } from "./db";
import { avisoDescarte, dismissOp, listOps, onQueueChanged, retryOp } from "./queue";
import { drainQueue } from "./sync";
import { origemOffline, pertenceAoContexto } from "./origem";
import { useOnline } from "./useOnline";

export interface OfflineQueueState {
  /** null enquanto o store carrega (SSR/primeiro tick). */
  items: OfflineOp[] | null;
  online: boolean;
  draining: boolean;
  pendingCount: number;
  errorCount: number;
  /** T-214 B-01: registros não enviados feitos em outra obra (ficam aguardando). */
  outraObraCount: number;
}

/** `soLeitura`: acompanha a fila sem enviar nada (o selo do alto); o envio fica com o `ConnectivityPortal`. */
export function useOfflineQueue({ soLeitura = false }: { soLeitura?: boolean } = {}) {
  const [items, setItems] = useState<OfflineOp[] | null>(null);
  // 5b (SEC-2): estado de conexão pelo hook compartilhado; aqui só o gatilho do drain.
  const online = useOnline();
  const [draining, setDraining] = useState(false);
  const storeRef = useRef<OfflineStore | null>(null);
  const drainingRef = useRef(false);

  // ---------------------------------------------------------------- store lazy
  const getStore = useCallback(async (): Promise<OfflineStore | null> => {
    if (storeRef.current) return storeRef.current;
    try {
      storeRef.current = await openOfflineStore();
      return storeRef.current;
    } catch {
      return null; // IndexedDB indisponível — fila desabilitada
    }
  }, []);

  const refresh = useCallback(async () => {
    const store = await getStore();
    if (!store) {
      setItems([]);
      return;
    }
    // T-214 B-01: registro de outra pessoa neste aparelho não aparece aqui.
    const contexto = origemOffline();
    setItems(
      (await listOps(store)).filter(
        (op) => !contexto || !op.origem || op.origem.userId === contexto.userId
      )
    );
  }, [getStore]);

  // ---------------------------------------------------------------- drain
  const flush = useCallback(async () => {
    if (drainingRef.current) return;
    const store = await getStore();
    if (!store) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    drainingRef.current = true;
    setDraining(true);
    try {
      await drainQueue({ store, origemAtual: origemOffline() });
    } finally {
      drainingRef.current = false;
      setDraining(false);
      await refresh();
    }
  }, [getStore, refresh]);

  // ---------------------------------------------------------------- ações
  const dismiss = useCallback(
    async (id: string) => {
      const store = await getStore();
      if (!store) return;
      // 5b: saída já no servidor com fotos só neste celular: confirmação explícita da perda.
      const op = (await listOps(store)).find((o) => o.id === id);
      const aviso = op ? avisoDescarte(op) : null;
      if (aviso && !window.confirm(aviso)) return;
      await dismissOp(store, id);
    },
    [getStore]
  );

  const retry = useCallback(
    async (id: string) => {
      const store = await getStore();
      if (!store) return;
      await retryOp(store, id);
      void flush();
    },
    [flush, getStore]
  );

  // ---------------------------------------------------------------- efeitos
  useEffect(() => {
    void refresh();

    const handleQueueChanged = () => void refresh();
    const unsubscribe = onQueueChanged(handleQueueChanged);
    if (soLeitura) return unsubscribe;

    const handleOnline = () => void flush();
    const handleVisible = () => {
      if (document.visibilityState === "visible") void flush();
    };

    window.addEventListener("online", handleOnline);
    document.addEventListener("visibilitychange", handleVisible);

    // Interval 60s — só dispara flush (drain já ignora quando vazio/offline).
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void flush();
    }, 60_000);

    return () => {
      unsubscribe();
      window.removeEventListener("online", handleOnline);
      document.removeEventListener("visibilitychange", handleVisible);
      window.clearInterval(interval);
    };
  }, [flush, refresh, soLeitura]);

  // T-214 B-01: pendente de OUTRA obra não conta como "pendente de sync" —
  // o drain não a envia aqui; aparece à parte, com a dica de voltar à obra.
  const contexto = origemOffline();
  const naoEnviadas = items?.filter((op) => op.status !== "error") ?? [];
  const pending = naoEnviadas.filter((op) => pertenceAoContexto(op, contexto));
  const outraObraCount = naoEnviadas.length - pending.length;
  const errors = items?.filter((op) => op.status === "error") ?? [];

  return {
    items,
    online,
    draining,
    pendingCount: pending.length,
    errorCount: errors.length,
    outraObraCount,
    flush,
    dismiss,
    retry,
  };
}
