/**
 * Ticket digital PÚBLICO da carga, sem login (T-250 fatia 4a, SPECS §Lote-Usina L7/L20).
 * Rota liberada no middleware (`/c/...`). Lê pela função `ticket_carga_publico`
 * (conexão do dono, só campos permitidos: sem motorista, sem preço, sem dado pessoal),
 * depois de conferir o sinal do código e contar a tentativa (`registrar_tentativa`).
 */
import type { Metadata } from "next";
import Link from "next/link";
import { TicketCarga } from "@/components/carga/TicketCarga";
import { getTicketPublico } from "@/lib/carga/queries";
import { urlTicketCarga } from "@/lib/domain/carga/ticket";
import { APP_URL } from "@/lib/app-url";
import { NOME_PRODUTO } from "@/lib/brand";
import { RodapeEstrata } from "@/components/brand/RodapeEstrata";
import { LinksLegais } from "@/components/legal/LinksLegais";
import { MENSAGEM_TICKET_PUBLICO } from "../mensagens";

export const metadata: Metadata = { title: `Ticket da carga — ${NOME_PRODUTO}`, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function TicketPublicoPage({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params;
  // O Next já entrega o parâmetro decodificado; decodificar de novo quebrava em `/c/%25`.
  const r = await getTicketPublico(codigo);

  return (
    <main className="min-h-screen bg-parchment px-4 py-6 space-y-4" data-testid="ticket-publico">
      {r.ok ? (
        <TicketCarga ticket={r.ticket} url={urlTicketCarga(APP_URL, r.ticket.codigo, r.ticket.rodovia, r.ticket.km)} />
      ) : (
        <p role="alert" className="max-w-sm mx-auto text-app-body text-status-block-text bg-paper border border-subtle rounded-lg p-4">
          {MENSAGEM_TICKET_PUBLICO[r.motivo]}
        </p>
      )}
      <p className="text-center">
        <Link href="/c" className="inline-flex items-center min-h-[44px] px-4 underline text-forest-ink">
          Consultar outro código
        </Link>
      </p>
      <LinksLegais className="text-forest-ink!" politicaHref={r.ok ? `/c/${r.ticket.codigo}/privacidade` : undefined} />
      <RodapeEstrata />
    </main>
  );
}
