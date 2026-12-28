import {
  autorDaDecisao,
  dataHoraDaDecisao,
  mensagemSemDecisoes,
  rotuloDaSituacao,
  type FichaDecisaoRow,
} from "@/lib/ficha/decisao";
import { autorDaEmissao, EVENTO_EMISSAO, type FichaEmissaoRow } from "@/lib/ficha/emissao";

type Evento =
  | { tipo: "decisao"; em: string; d: FichaDecisaoRow }
  | { tipo: "emissao"; em: string; e: FichaEmissaoRow };

/**
 * Histórico de decisões da ficha (0182_ficha_decisao): cada mudança de status, em ordem cronológica, com data e hora
 * de Brasília, quem decidiu, de qual situação para qual e a justificativa. Só vale a partir de `desde`; o estado vazio
 * diz isso em vez de fingir que nunca houve decisão antes.
 *
 * 0228: junto das decisões, em ordem de data, vêm os PDFs emitidos antes da validação ("PDF não validado emitido"),
 * com quem e quando. O laboratório lê as emissões e, desde a 0240, as decisões das fichas dele.
 */
export function HistoricoDecisoes({
  decisoes,
  desde,
  emissoes = [],
}: {
  decisoes: readonly FichaDecisaoRow[];
  desde: string | null;
  emissoes?: readonly FichaEmissaoRow[];
}) {
  const eventos: Evento[] = [
    ...decisoes.map((d): Evento => ({ tipo: "decisao", em: d.feito_em, d })),
    ...emissoes.map((e): Evento => ({ tipo: "emissao", em: e.emitido_em, e })),
  ].sort((a, b) => new Date(a.em).getTime() - new Date(b.em).getTime());

  return (
    <section
      className="p-6 max-w-[1400px] mx-auto"
      data-testid="ficha-historico-decisoes"
      aria-labelledby="ficha-historico-decisoes-titulo"
    >
      <div className="bg-paper border border-subtle rounded-lg p-5">
        <h2 id="ficha-historico-decisoes-titulo" className="font-sans font-bold text-forest-ink text-sm mb-4">
          Histórico de decisões
        </h2>
        {eventos.length === 0 ? (
          <p className="text-app-body text-lichen" data-testid="ficha-historico-decisoes-vazio">
            {mensagemSemDecisoes(desde)}
          </p>
        ) : (
          <ol className="space-y-3">
            {eventos.map((ev) =>
              ev.tipo === "decisao" ? (
                <li key={`d-${ev.d.id}`} className="border-l-2 border-subtle pl-3 min-w-0" data-testid={`ficha-decisao-${ev.d.id}`}>
                  <div className="flex items-center gap-2 flex-wrap mb-1 min-w-0">
                    <span className="text-app-label text-lichen">{dataHoraDaDecisao(ev.d.feito_em)}</span>
                    <span className="text-app-label text-lichen break-words min-w-0">· {autorDaDecisao(ev.d)}</span>
                  </div>
                  <p className="text-app-body text-forest-ink">
                    <span className="font-semibold">{rotuloDaSituacao(ev.d.de_status)}</span>
                    {" → "}
                    <span className="font-semibold">{rotuloDaSituacao(ev.d.para_status)}</span>
                  </p>
                  {ev.d.justificativa && (
                    <p className="text-app-label text-lichen mt-1 break-words">Justificativa: {ev.d.justificativa}</p>
                  )}
                </li>
              ) : (
                <li key={`e-${ev.e.id}`} className="border-l-2 border-subtle pl-3 min-w-0" data-testid={`ficha-emissao-${ev.e.id}`}>
                  <div className="flex items-center gap-2 flex-wrap mb-1 min-w-0">
                    <span className="text-app-label text-lichen">{dataHoraDaDecisao(ev.e.emitido_em)}</span>
                    <span className="text-app-label text-lichen break-words min-w-0">· {autorDaEmissao(ev.e)}</span>
                  </div>
                  <p className="text-app-body text-forest-ink">
                    <span className="font-semibold">{EVENTO_EMISSAO}</span>
                  </p>
                  <p className="text-app-label text-lichen mt-1 break-words">
                    Situação da ficha: {rotuloDaSituacao(ev.e.ficha_status)} · versão {ev.e.ficha_versao}
                  </p>
                </li>
              ),
            )}
          </ol>
        )}
      </div>
    </section>
  );
}
