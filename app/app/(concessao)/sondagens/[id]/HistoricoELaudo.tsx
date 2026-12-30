import { ExportarPdfIcon } from "@/components/icons/acao";
import { dataHora } from "@/lib/domain/testemunho/extracao";
import type { ItemLinhaDoTempo } from "@/lib/domain/testemunho/linha_do_tempo";

/** Linha do tempo da peça, da mais nova à mais antiga. Leitura que falhou vira alerta, nunca lista vazia. */
export function HistoricoDoTestemunho({ leitura }: { leitura: { ok: true; linha: readonly ItemLinhaDoTempo[] } | { ok: false; error: string } }) {
  return (
    <section aria-labelledby="historico-testemunho" className="space-y-2">
      <h2 id="historico-testemunho" className="font-display text-app-h2 text-forest-ink">
        Histórico do testemunho
      </h2>
      {!leitura.ok ? (
        <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">
          {leitura.error}
        </p>
      ) : leitura.linha.length === 0 ? (
        <p className="text-app-body text-lichen">Nada registrado ainda. A extração, os envios e o que o laboratório registrar aparecem aqui.</p>
      ) : (
        <ol className="divide-y divide-border-subtle">
          {leitura.linha.map((i) => (
            <li key={i.id} className="py-2">
              <p className="text-app-body font-semibold text-forest-ink">{i.titulo}</p>
              {i.detalhes.map((d) => (
                <p key={d} className="text-app-body text-forest-ink tnum wrap-break-word">
                  {d}
                </p>
              ))}
              <p className="text-app-label text-lichen tnum">
                {dataHora(i.em)}
                {i.por && ` por ${i.por}`}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Laudo em PDF, ou o que falta para ele sair. `faltas` nulo = não deu para conferir. */
export function LaudoDoTestemunho({ sondagemId, faltas }: { sondagemId: string; faltas: readonly string[] | null }) {
  return (
    <section aria-labelledby="laudo-testemunho" className="space-y-2">
      <h2 id="laudo-testemunho" className="font-display text-app-h2 text-forest-ink">
        Laudo do testemunho
      </h2>
      {faltas === null ? (
        <p role="alert" className="rounded-input bg-status-block-bg px-3 py-2 text-app-body text-status-block-text">
          Não foi possível conferir se o laudo pode sair. Atualize a página.
        </p>
      ) : faltas.length > 0 ? (
        <>
          <p className="text-app-body text-lichen">O laudo ainda não pode sair. Falta:</p>
          <ul className="list-disc space-y-1 pl-5 text-app-body text-forest-ink">
            {faltas.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="text-app-body text-lichen">Reúne a extração, o recebimento, as camadas e os ensaios. O campo de assinatura sai em branco.</p>
          {/* `<a>` comum, não `<Link>`: o prefetch executaria a rota. */}
          <a href={`/api/sondagens/${sondagemId}/laudo`} download className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
            <ExportarPdfIcon aria-hidden="true" />
            Baixar laudo (PDF)
          </a>
        </>
      )}
    </section>
  );
}
