/**
 * Detalhe da descarga (T-250 6b, DECISÃO-91): dados, faixa da chegada, localização e as fotos (leitura do
 * termômetro, descarga estampada, retorno à usina). A linha é lida sob RLS e só então as fotos são assinadas
 * (`getDescarga`); quem não vê a descarga recebe "não encontrada". Aberta pela lista do dia em `/descarga` e
 * pela ocorrência da NC. Página comum (sem overlay).
 */
import { BackLink } from "@/components/ui/BackLink";
import { requireUser } from "@/lib/auth";
import { getDescarga } from "@/lib/descarga/queries";
import {
  DESCARGA_CONFERENCIA_MOTIVO_LABEL,
  DESCARGA_LOCALIZACAO_LABEL,
  DESCARGA_STATUS_LABEL,
  isDescargaConferenciaMotivo,
} from "@/lib/descarga/status";
import { formatDecimal, FUSO_PADRAO } from "@/lib/domain/format";
import { rotuloFaixa } from "@/lib/trecho/status";

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex justify-between gap-3 py-1 border-b border-subtle last:border-b-0">
      <dt className="text-lichen">{rotulo}</dt>
      <dd className="font-semibold text-forest-ink text-right">{valor}</dd>
    </div>
  );
}

function Foto({ url, alt }: { url: string | null; alt: string }) {
  if (!url) return null;
  return (
    <figure className="space-y-1">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={alt} className="w-full max-h-80 object-contain rounded-md bg-forest-ink/5" />
      <figcaption className="text-app-label text-lichen">{alt}</figcaption>
    </figure>
  );
}

export default async function DescargaDetalhePage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const d = await getDescarga(id);
  if (!d) return <p className="p-4 text-app-body">Descarga não encontrada.</p>;

  const quando = new Date(d.dataHora).toLocaleString("pt-BR", { timeZone: FUSO_PADRAO, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const motivos = d.conferenciaMotivos.map((m) => (isDescargaConferenciaMotivo(m) ? DESCARGA_CONFERENCIA_MOTIVO_LABEL[m] : m)).join("; ");

  return (
    <div className="p-4 lg:p-6 max-w-[720px] mx-auto space-y-4" data-testid="descarga-detalhe">
      <BackLink href="/descarga" label="Voltar às descargas" />
      <header>
        <p className="font-mono font-bold text-forest-ink text-3xl">{d.codigo}</p>
        <p className="text-app-body font-semibold">{DESCARGA_STATUS_LABEL[d.status]}</p>
      </header>
      {d.fotosPendentes && <p className="rounded-md bg-status-warn-bg text-status-warn-text p-2 font-semibold">Foto pendente de envio</p>}
      {d.conferenciaStatus === "pendente" && <p className="rounded-md bg-status-warn-bg text-status-warn-text p-2">Pendência de conferência: {motivos}</p>}
      <dl className="text-app-body">
        <Linha rotulo="Data e hora" valor={quando} />
        <Linha rotulo="Local" valor={`${d.rodovia} km ${formatDecimal(d.km, 3)} · ${rotuloFaixa(d.faixa)}`} />
        <Linha rotulo="Temperatura na chegada" valor={`${formatDecimal(d.temperaturaC, 1)} °C`} />
        <Linha rotulo="Faixa da chegada" valor={d.faixaChegada ? `${formatDecimal(d.faixaChegada.min, 1)}–${formatDecimal(d.faixaChegada.max, 1)} °C` : "carga não ligada"} />
        <Linha rotulo="Localização" valor={d.localizacao ? DESCARGA_LOCALIZACAO_LABEL[d.localizacao] : "—"} />
        {d.gps && (
          <Linha
            rotulo="GPS"
            valor={`${d.gps.lat.toFixed(6)}, ${d.gps.lng.toFixed(6)} · ±${Math.round(d.gps.precisaoM)} m${d.gps.distanciaM !== null ? ` · ${Math.round(d.gps.distanciaM)} m do km` : ""}`}
          />
        )}
        {d.anonimizadaEm && (
          <Linha rotulo="GPS" valor={`Apagado em ${new Date(d.anonimizadaEm).toLocaleDateString("pt-BR", { timeZone: FUSO_PADRAO })} pelo prazo de guarda`} />
        )}
        {d.outraObra && <Linha rotulo="Carga de outra obra" valor={d.justificativaObra ?? "—"} />}
        {d.kmForaTrecho && <Linha rotulo="Km fora do trecho" valor={d.justificativaKm ?? "—"} />}
        {d.recusaObservacao && <Linha rotulo="Retorno à usina" valor={`${d.recusaObservacao}${d.recusaEncerrada ? " · recusa encerrada" : ""}`} />}
        {d.motivoCancelamento && <Linha rotulo="Cancelada" valor={d.motivoCancelamento} />}
      </dl>
      <div className="space-y-3">
        <Foto url={d.fotos.termometro} alt="Foto da leitura do termômetro" />
        <Foto url={d.fotos.descarga} alt="Foto da descarga (com estampa)" />
        <Foto url={d.fotos.retorno} alt="Foto do retorno à usina" />
      </div>
    </div>
  );
}
