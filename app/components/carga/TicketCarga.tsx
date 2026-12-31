import clsx from "clsx";
import { QrCode } from "@/components/ui/QrCode";
import { formatDecimal, formatKm, FUSO_PADRAO } from "@/lib/domain/format";
import { formatarPlaca } from "@/lib/domain/placa";
import { rotuloFaixa, TRECHO_SENTIDO_LABEL, type TrechoSentido } from "@/lib/trecho/status";
import { AVISO_RETIDA, RETENCAO_DESTINO_LABEL, SAIDA_STATUS_LABEL, type RetencaoDestino } from "@/lib/carga/status";
import type { TicketCargaDados } from "@/lib/carga/schema";
import { SelosLocalizacao } from "./SelosLocalizacao";

/**
 * Ticket digital da carga (T-250 fatia 4a, SPECS §Lote-Usina L5–L7; modelo visual
 * em `DESIGN.md`). Código grande no topo,
 * PLACA ACIMA do QR, km de destino abaixo do QR em destaque. Sem motorista, sem preço.
 * Usado em tela cheia na saída (`/saidas`) e no ticket público (`/c/<código>`).
 */
export interface TicketCargaProps {
  ticket: TicketCargaDados;
  /** Link do QR (`urlTicketCarga`). */
  url: string;
}

function dataHoraBrasilia(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", { timeZone: FUSO_PADRAO, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex justify-between gap-3 py-1 border-b border-subtle last:border-b-0">
      <dt className="shrink-0 text-lichen">{rotulo}</dt>
      <dd className="min-w-0 break-words font-semibold text-forest-ink text-right">{valor}</dd>
    </div>
  );
}

export function TicketCarga({ ticket: t, url }: TicketCargaProps) {
  const retida = t.status === "retida";
  const cancelada = t.status === "cancelada";
  const destino = `${t.rodovia} km ${formatKm(t.km)}`;
  const sentido = TRECHO_SENTIDO_LABEL[t.sentido as TrechoSentido] ?? t.sentido;
  const faixa = rotuloFaixa(t.faixa);

  return (
    <article className="max-w-sm mx-auto bg-paper border border-subtle rounded-lg p-5 space-y-4" data-testid="ticket-carga">
      <header className="text-center space-y-1">
        <p className="text-app-body font-semibold text-forest-ink" data-testid="ticket-concessionaria">{t.cliente || "Concessionária não informada"}</p>
        <p className="text-app-label text-lichen">Ticket de carga</p>
        <p className="font-mono font-bold text-forest-ink text-4xl" data-testid="ticket-codigo">{t.codigo}</p>
        <p
          className={clsx(
            "inline-block px-3 py-1 rounded-full text-app-label font-semibold",
            retida && "bg-status-block-bg text-status-block-text",
            cancelada && "bg-status-warn-bg text-status-warn-text",
            !retida && !cancelada && "bg-status-ok-bg text-status-ok-text"
          )}
        >
          {SAIDA_STATUS_LABEL[t.status]}
        </p>
        {/* 4b (DECISÃO-74): só o selo; a coordenada e a foto ficam fora do ticket público. */}
        <SelosLocalizacao localizacao={t.localizacao} imprecisa={t.localizacaoImprecisa} className="justify-center pt-1" />
      </header>

      {retida && (
        <div role="alert" className="rounded-md bg-status-block-bg text-status-block-text p-3 text-app-body font-semibold">
          {AVISO_RETIDA}
          {t.retencaoDestino && (
            <span className="block font-normal mt-1">
              Destino: {RETENCAO_DESTINO_LABEL[t.retencaoDestino as RetencaoDestino] ?? t.retencaoDestino}
              {t.retencaoEncerrada ? " · retenção encerrada" : ""}
            </span>
          )}
        </div>
      )}
      {t.fotosPendentes && (
        <p className="rounded-md bg-status-warn-bg text-status-warn-text p-2 text-app-label font-semibold text-center" data-testid="ticket-foto-pendente">
          Foto pendente de envio
        </p>
      )}
      {t.descarga && (
        <p
          data-testid="ticket-descarga"
          className={clsx(
            "rounded-md p-2 text-app-body font-semibold text-center",
            t.descarga.status === "registrada" ? "bg-status-ok-bg text-status-ok-text" : "bg-status-block-bg text-status-block-text"
          )}
        >
          {t.descarga.status === "registrada" ? "Descarregada" : "Recusada na pista (retorno à usina)"} em {dataHoraBrasilia(t.descarga.dataHora)}
        </p>
      )}
      {cancelada && (
        <div role="alert" className="rounded-md bg-status-warn-bg text-status-warn-text p-3 text-app-body font-semibold">
          Carga cancelada — este código não vale mais.
        </div>
      )}

      <div className="text-center space-y-2">
        <p className="font-mono font-bold text-forest-ink text-2xl" data-testid="ticket-placa">{formatarPlaca(t.placa)}</p>
        <div className="flex justify-center">
          <QrCode value={url} size={200} level="M" ariaLabel={`QR Code da carga ${t.codigo}`} />
        </div>
        <p className="font-mono font-bold text-forest-ink text-xl" data-testid="ticket-destino">{destino}</p>
        <p className="text-app-body text-lichen">{sentido} · {faixa}</p>
      </div>

      <dl className="text-app-body">
        <Linha rotulo="Obra de destino" valor={t.obra} />
        <Linha rotulo="Usina" valor={t.usina} />
        <Linha rotulo="Lote" valor={t.lote} />
        <Linha rotulo="Traço" valor={t.traco} />
        <Linha rotulo="Data e hora" valor={dataHoraBrasilia(t.dataHora)} />
        <Linha rotulo="Peso" valor={`${formatDecimal(t.pesoT, 3)} t`} />
        <Linha rotulo="Temperatura" valor={`${formatDecimal(t.temperaturaC, 1)} °C`} />
        <Linha rotulo="Ticket da balança" valor={t.ticketBalanca} />
      </dl>
    </article>
  );
}
