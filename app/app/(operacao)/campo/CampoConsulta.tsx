"use client";

import { useState } from "react";
import { useHidratado } from "@/lib/hooks/useHidratado";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toBadgeStatus as loteToBadge } from "@/lib/lote/schema";
import { formatDate } from "@/lib/domain/format";
import { QrScanner } from "@/components/ui/QrScanner";
import { parseEquipamentoIdentifier } from "@/lib/equipamento/identifier";
import { consultarTicketAction } from "./actions";
import { NovoIcon } from "@/components/icons/acao";

/**
 * CampoConsulta (T-66) — núcleo do hub de campo.
 *
 * Fluxo: scan QR (ou digitação) → consultarTicketAction → resumo do lote
 * (status/dosagem/quantidade) → CTA "Registrar aplicação" com o lote
 * pré-preenchido (/campo/aplicar?loteId=…, wizard T-30). Ticket inexistente
 * é mensagem normal, não erro de tela.
 *
 * Dispatcher (QR-equipamento, 2026-08-24): o valor lido que casa URL de
 * equipamento ou código EQ-XXXXXX sai do fluxo de lote e abre o wizard de
 * nova ficha com o equipamento identificado (/fichas/nova).
 */

interface LoteResumo {
  id: string;
  ticket: string;
  data_usinagem: string;
  status: string;
  quantidade_usinada_t: number | null;
  dosagem: { numero: string; tipo_ligante: string } | null;
}

/**
 * `podeVerLote`: a guarda de `/lotes` (`podeVerLotes`) deixa o usuário abrir o lote; sem isso o botão some.
 * `podeRegistrar`: `podeGerirAplicacao` (0204; só gestor e administrador cadastram à mão); sem isso o botão "Registrar
 * aplicação deste lote" some.
 */
export function CampoConsulta({ podeVerLote = true, podeRegistrar = true }: { podeVerLote?: boolean; podeRegistrar?: boolean }) {
  const router = useRouter();
  // Antes de carregar, o envio nativo do formulário recarregaria a página e apagaria o número digitado.
  const pronto = useHidratado();
  const [ticket, setTicket] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [lote, setLote] = useState<LoteResumo | null>(null);
  const [naoEncontrado, setNaoEncontrado] = useState(false);

  async function consultar(t: string) {
    const valor = t.trim();
    if (!valor) return;

    // Dispatcher QR-equipamento: URL do QR impresso ou código EQ-XXXXXX
    // abre o wizard de nova ficha em vez de consultar ticket de lote.
    const ident = parseEquipamentoIdentifier(valor);
    if (ident) {
      const query = ident.id
        ? `equipamento=${encodeURIComponent(ident.id)}`
        : `codigo=${encodeURIComponent(ident.codigo as string)}`;
      router.push(`/fichas/nova?${query}`);
      return;
    }

    setBuscando(true);
    setErro(null);
    setNaoEncontrado(false);
    setLote(null);
    try {
      const result = await consultarTicketAction(valor);
      if (!result.ok) {
        setErro(result.error);
      } else if (!result.lote) {
        setNaoEncontrado(true);
        setTicket(valor);
      } else {
        setLote(result.lote);
        setTicket(result.lote.ticket);
      }
    } catch {
      setErro("Sem conexão para consultar o ticket.");
    } finally {
      setBuscando(false);
    }
  }

  return (
    <div className="space-y-5" data-testid="campo-consulta">
      <QrScanner onTicket={(t) => void consultar(t)} />

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void consultar(ticket);
        }}
      >
        {/* DS §Campo: "inputs grandes (≥56px alvo)" — mão suja/enluvada,
            tela vista sob sol, sem espaço pra toque de precisão. */}
        <input
          type="text"
          inputMode="numeric"
          value={ticket}
          onChange={(e) => setTicket(e.target.value)}
          placeholder="Nº do ticket (digitação manual)"
          aria-label="Número do ticket"
          data-testid="campo-input-ticket"
          className="flex-1 min-w-0 min-h-[56px] px-3 rounded border border-input bg-paper text-[16px] text-forest-ink focus:outline-hidden focus:ring-2 focus:ring-accent-500/40 focus:border-accent-500"
        />
        <button
          type="submit"
          disabled={buscando || !pronto}
          data-testid="campo-btn-consultar"
          className="min-h-[56px] px-5 flex items-center justify-center rounded-sm bg-forest-ink text-parchment text-[15px] font-bold disabled:opacity-60 hover:brightness-95 transition-colors whitespace-nowrap"
        >
          {buscando ? "Consultando…" : "Consultar"}
        </button>
      </form>

      {erro && (
        <p
          role="alert"
          data-testid="campo-erro"
          className="text-app-body text-status-block-text p-2 bg-status-block-bg rounded"
        >
          {erro}
        </p>
      )}

      {naoEncontrado && (
        <p
          data-testid="campo-nao-encontrado"
          className="text-app-body text-status-warn-text p-3 bg-status-warn-bg rounded border border-status-warn-dot"
        >
          Ticket <strong>{ticket}</strong> não encontrado nesta obra. Confira o
          número ou registre o ticket na usinagem antes de aplicar.
        </p>
      )}

      {lote && (
        <div
          data-testid="campo-lote-resumo"
          className="rounded-lg border border-subtle bg-paper p-4 elev-lattice space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-label-sm font-sans font-semibold text-lichen uppercase tracking-wide">
                Lote do ticket
              </p>
              <p className="text-[20px] font-bold text-forest-ink leading-tight">
                {lote.ticket}
              </p>
            </div>
            <StatusBadge status={loteToBadge(lote.status as never)} />
          </div>
          <dl className="grid grid-cols-2 gap-3 text-app-body">
            <div>
              <dt className="text-app-label text-lichen">Usinagem</dt>
              <dd className="text-forest-ink font-semibold">
                {formatDate(lote.data_usinagem)}
              </dd>
            </div>
            <div>
              <dt className="text-app-label text-lichen">Quantidade</dt>
              <dd className="text-forest-ink font-semibold">
                {lote.quantidade_usinada_t != null
                  ? `${lote.quantidade_usinada_t.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} t`
                  : "—"}
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-app-label text-lichen">Dosagem</dt>
              <dd className="text-forest-ink font-semibold">
                {lote.dosagem
                  ? `${lote.dosagem.numero} · ${lote.dosagem.tipo_ligante}`
                  : "—"}
              </dd>
            </div>
          </dl>
          <div className="flex flex-col sm:flex-row gap-2 pt-1">
            {podeRegistrar && (
            <button
              type="button"
              data-testid="campo-btn-registrar"
              onClick={() =>
                router.push(`/campo/aplicar?loteId=${encodeURIComponent(lote.id)}`)
              }
              className="flex-1 min-h-[56px] flex items-center justify-center rounded-sm bg-forest-ink text-parchment text-[15px] font-bold gap-2 hover:bg-forest-ink-hover transition-colors"
            >
              <NovoIcon width={20} height={20} />
              Registrar aplicação deste lote
            </button>
            )}
            {podeVerLote && (
              <Link
                href={`/lotes/${lote.id}`}
                className="flex-1 min-h-[56px] flex items-center justify-center rounded-sm border border-subtle text-center text-[14px] font-bold text-forest-ink hover:bg-parchment transition-colors"
              >
                Ver lote
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
