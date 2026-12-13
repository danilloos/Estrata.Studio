"use client";

import { useCallback, useEffect, useState } from "react";
import { TicketOffline } from "@/components/carga/TicketOffline";
import { formatarPlaca } from "@/lib/domain/placa";
import { urlTicketCarga } from "@/lib/domain/carga/ticket";
import { APP_URL } from "@/lib/app-url";
import { openOfflineStore } from "@/lib/offline/db";
import { listOps, onQueueChanged } from "@/lib/offline/queue";
import type { OfflineOp, SaidaCreatePayload } from "@/lib/offline/protocol";

/**
 * Saídas feitas sem internet que ainda estão no celular (T-250 fatia 5, DECISÃO-83/L27): o fiscal reabre
 * o ticket (código, placa, QR) e vê a situação — aguardando sinal, fotos pendentes de envio ou recusada.
 * Só lê a fila; quem envia é o drain do portal de conectividade.
 */
export function situacaoSaidaNaFila(op: OfflineOp): string {
  const p = op.payload as SaidaCreatePayload;
  // 5b: dados já no servidor: erro de foto não é recusa (as fotos tentam de novo).
  if (p.sincronizada) return "No servidor · foto pendente de envio";
  if (op.status === "error") return `Recusada: ${op.lastError ?? "erro"}`;
  return "Aguardando sinal para enviar";
}

export function SaidasNoAparelho({ loteId }: { loteId: string }) {
  const [ops, setOps] = useState<OfflineOp[]>([]);
  const [aberta, setAberta] = useState<OfflineOp | null>(null);

  const carregar = useCallback(async () => {
    try {
      const todas = await listOps(await openOfflineStore());
      setOps(todas.filter((o) => o.kind === "saida_create" && (o.payload as SaidaCreatePayload).dados.lote_id === loteId));
    } catch {
      setOps([]); // IndexedDB indisponível: nada guardado neste celular
    }
  }, [loteId]);

  useEffect(() => {
    void carregar();
    return onQueueChanged(() => void carregar());
  }, [carregar]);

  if (ops.length === 0) return null;
  return (
    <section className="space-y-2" data-testid="saidas-no-aparelho">
      <h3 className="font-semibold text-forest-ink">No celular, não sincronizadas ({ops.length})</h3>
      <ul className="space-y-2">
        {ops.map((op) => {
          const p = op.payload as SaidaCreatePayload;
          return (
            <li key={op.id}>
              <button type="button" onClick={() => setAberta(op)}
                className="flex items-center justify-between gap-3 w-full min-h-[56px] px-4 rounded-md border border-status-warn-text bg-paper text-left">
                <span>
                  <span className="block font-mono font-bold">{p.ticket.codigo}</span>
                  <span className="block text-app-label text-lichen">
                    {formatarPlaca(p.ticket.placa)} · {situacaoSaidaNaFila(op)}
                    {p.envioMotoristaPendente ? " · envio ao motorista pendente" : ""}
                  </span>
                </span>
                <span className="text-app-label font-semibold">Ver ticket</span>
              </button>
            </li>
          );
        })}
      </ul>
      {aberta && (
        <TicketOffline opId={aberta.id} payload={aberta.payload as SaidaCreatePayload} onFechar={() => setAberta(null)}
          url={urlTicketCarga(APP_URL, (aberta.payload as SaidaCreatePayload).ticket.codigo,
            (aberta.payload as SaidaCreatePayload).ticket.rodovia, (aberta.payload as SaidaCreatePayload).ticket.km)} />
      )}
    </section>
  );
}
