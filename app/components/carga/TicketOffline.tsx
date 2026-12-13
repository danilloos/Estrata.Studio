"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { TicketCarga } from "./TicketCarga";
import { formatKm } from "@/lib/domain/format";
import { formatarPlaca } from "@/lib/domain/placa";
import { linkWhatsapp } from "@/lib/domain/telefone";
import { mensagemMotorista } from "@/lib/domain/carga/ticket";
import { openOfflineStore } from "@/lib/offline/db";
import { marcarEnvioMotorista } from "@/lib/offline/queue";
import { useOnline } from "@/lib/offline/useOnline";
import type { SaidaCreatePayload } from "@/lib/offline/protocol";

/**
 * Ticket da saída feita SEM INTERNET, em tela cheia (T-250 fatia 5, DECISÃO-83, L38): código, placa e QR
 * (o km está no texto do QR, legível sem internet). "Enviar ao motorista" sem sinal fica pendente na fila;
 * quando a conexão volta, o botão "Enviar agora" aparece em destaque (o navegador só abre o WhatsApp com
 * um toque do fiscal). Portal no `document.body` (mesma razão do TicketTelaCheia).
 */
export interface TicketOfflineProps {
  opId: string;
  payload: SaidaCreatePayload;
  /** Link do QR (`urlTicketCarga`), montado por quem chama. */
  url: string;
  onFechar: () => void;
}

const BOTAO = "w-full min-h-[56px] rounded-md font-semibold text-app-body";

export function TicketOffline({ opId, payload, url, onFechar }: TicketOfflineProps) {
  const online = useOnline();
  const [pendente, setPendente] = useState(payload.envioMotoristaPendente === true);
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  const t = payload.ticket;
  const liberada = t.status === "emitida";
  const zap = payload.motoristaWhatsapp
    ? linkWhatsapp(
        payload.motoristaWhatsapp,
        mensagemMotorista({ codigo: t.codigo, placa: formatarPlaca(t.placa), destino: `${t.rodovia} km ${formatKm(t.km)}`, url })
      )
    : null;

  async function guardarPendente(valor: boolean) {
    setPendente(valor);
    try {
      await marcarEnvioMotorista(await openOfflineStore(), opId, valor);
    } catch {
      // IndexedDB indisponível: o pedido vale só nesta tela.
    }
  }

  if (!montado) return null;
  return createPortal(
    <div className="fixed inset-0 z-[70] overflow-y-auto bg-paper px-4 py-5 space-y-4" data-testid="ticket-offline">
      <p role="status" className="max-w-sm mx-auto rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body font-semibold">
        Saída gravada no celular, sem internet. Ela sobe ao servidor quando houver sinal. O motorista pode ler o QR agora.
      </p>
      <TicketCarga ticket={t} url={url} />
      <div className="max-w-sm mx-auto space-y-3">
        {liberada && zap && online && (
          <a href={zap} target="_blank" rel="noopener noreferrer" onClick={() => void guardarPendente(false)}
            className={`${BOTAO} flex items-center justify-center ${pendente ? "bg-forest-ink text-paper" : "border border-subtle text-forest-ink"}`}>
            {pendente ? "Enviar agora ao motorista" : "Enviar ao motorista"}
          </a>
        )}
        {liberada && zap && !online && (
          <button type="button" onClick={() => void guardarPendente(true)} disabled={pendente}
            className={`${BOTAO} border border-subtle text-forest-ink disabled:opacity-60`}>
            {pendente ? "Envio ao motorista na fila (sem sinal)" : "Enviar ao motorista"}
          </button>
        )}
        {pendente && !online && (
          <p className="text-app-label text-lichen">Quando o sinal voltar, toque em &quot;Enviar agora ao motorista&quot; (aqui ou na lista de saídas no celular).</p>
        )}
        <button type="button" onClick={onFechar} className={`${BOTAO} border border-subtle`}>
          Nova saída
        </button>
      </div>
    </div>,
    document.body
  );
}
