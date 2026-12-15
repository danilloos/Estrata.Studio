import {
  autorDaDecisao,
  dataHoraDaDecisao,
  mensagemSemDecisoes,
  rotuloDaSituacao,
  type FichaDecisaoRow,
} from "@/lib/ficha/decisao";

/**
 * Histórico de decisões da ficha (0182_ficha_decisao): cada mudança de status, em ordem cronológica, com data e hora
 * de Brasília, quem decidiu, de qual situação para qual e a justificativa. Só vale a partir de `desde`; o estado vazio
 * diz isso em vez de fingir que nunca houve decisão antes.
 */
export function HistoricoDecisoes({
  decisoes,
  desde,
}: {
  decisoes: readonly FichaDecisaoRow[];
  desde: string | null;
}) {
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
        {decisoes.length === 0 ? (
          <p className="text-app-body text-lichen" data-testid="ficha-historico-decisoes-vazio">
            {mensagemSemDecisoes(desde)}
          </p>
        ) : (
          <ol className="space-y-3">
            {decisoes.map((d) => (
              <li key={d.id} className="border-l-2 border-subtle pl-3 min-w-0" data-testid={`ficha-decisao-${d.id}`}>
                <div className="flex items-center gap-2 flex-wrap mb-1 min-w-0">
                  <span className="text-app-label text-lichen">{dataHoraDaDecisao(d.feito_em)}</span>
                  <span className="text-app-label text-lichen break-words min-w-0">· {autorDaDecisao(d)}</span>
                </div>
                <p className="text-app-body text-forest-ink">
                  <span className="font-semibold">{rotuloDaSituacao(d.de_status)}</span>
                  {" → "}
                  <span className="font-semibold">{rotuloDaSituacao(d.para_status)}</span>
                </p>
                {d.justificativa && (
                  <p className="text-app-label text-lichen mt-1 break-words">Justificativa: {d.justificativa}</p>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
