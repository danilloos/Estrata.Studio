/**
 * Tela — Um envio de testemunhos ao laboratório (migration 0244). É a página que o QR da guia abre: fica em `(concessao)` para
 * abrir sem obra ativa. Quem só é laboratório não entra: a tela dele é a do recebimento, que ainda não existe.
 */

import Link from "next/link";
import { notFound } from "next/navigation";
import { ehSoLaboratorio, podeCancelarRemessa, requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/domain/format";
import { agruparPorCaixa, listaDeLetras } from "@/lib/domain/testemunho/envio";
import { dataHora } from "@/lib/domain/testemunho/extracao";
import { lerEnvio } from "@/lib/testemunho/envio";
import { ImprimirIcon } from "@/components/icons/acao";
import { BackLink } from "@/components/ui/BackLink";
import { DetailField } from "@/components/ui/DetailField";
import { ErrorState } from "@/components/ui/ErrorState";
import { SituacaoEnvio } from "@/app/(operacao)/sondagens/testemunho/envios/SituacaoEnvio";
import { CancelarEnvio, RetirarDoEnvio } from "./MudarEnvio";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cartao = "rounded-card bg-section-registry elev-lattice p-4 lg:p-5";

export default async function EnvioTestemunhoPage(props: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await props.params;
  if (!UUID.test(id) || (await ehSoLaboratorio())) notFound();
  const r = await lerEnvio(id);
  if (r.ok && !r.envio) notFound();
  if (!r.ok || !r.envio) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <ErrorState titulo="Não foi possível carregar o envio" descricao={r.ok ? "" : r.error} />
      </div>
    );
  }
  const e = r.envio;
  const muda = !e.cancelamento && (await podeCancelarRemessa(e.projetoId));
  const lab = e.laboratorio;
  const variosTestemunhos = e.testemunhos.length > 1;

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/sondagens/testemunho/envios" label="Envios ao laboratório" />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-display text-app-h1 text-forest-ink">Envio {e.codigo}</h1>
          <SituacaoEnvio cancelado={e.cancelamento !== null} />
        </div>
        {!e.cancelamento && (
          <div className="flex flex-wrap gap-2">
            {muda && <CancelarEnvio envioId={e.id} codigo={e.codigo} />}
            <Link href={`/guias/testemunho?envio=${e.id}`} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
              <ImprimirIcon aria-hidden="true" />
              Imprimir guia
            </Link>
          </div>
        )}
      </header>

      {e.cancelamento && (
        <section className={cartao} aria-label="Cancelamento">
          <h2 className="font-display text-app-card text-forest-ink">Envio cancelado</h2>
          <p className="mt-1 text-app-body text-forest-ink wrap-break-word">{e.cancelamento.motivo}</p>
          <p className="mt-1 text-app-label text-lichen">
            {e.cancelamento.por}, {dataHora(e.cancelamento.em)}. Os testemunhos voltaram a ficar disponíveis para envio.
          </p>
        </section>
      )}

      <section className={cartao} aria-label="Dados do envio">
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <DetailField label="Laboratório de destino" value={lab?.nome ?? "Não informado"} sub={lab ? [lab.municipio, lab.uf].filter(Boolean).join("/") : null} />
          <DetailField label="Data do envio" value={formatDate(e.dataEnvio)} />
          <DetailField label="Quem leva as peças" value={e.transportadoPor} />
          <DetailField label="Despachado por" value={e.despachadoPor} sub={dataHora(e.despachadoEm)} />
          {e.observacao && (
            <div className="sm:col-span-2 lg:col-span-4">
              <DetailField label="Observação" value={e.observacao} multiline />
            </div>
          )}
        </dl>
      </section>

      {agruparPorCaixa(e.testemunhos).map((c) => (
        <section key={c.caixa} className={cartao} aria-label={c.caixa}>
          <h2 className="font-display text-app-card text-forest-ink">{c.caixa}</h2>
          <ul className="mt-2 divide-y divide-border-subtle">
            {c.itens.map((t) => (
              <li key={t.sondagemId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
                <div className="min-w-0">
                  <Link href={`/sondagens/${t.sondagemId}`} className="inline-flex min-h-[44px] items-center text-app-body font-semibold text-forest-ink tnum underline underline-offset-2">
                    {t.codigo}
                  </Link>
                  <p className="text-app-label text-lichen">
                    {t.local}. Camadas: {listaDeLetras(t.letras)}
                  </p>
                </div>
                {muda && variosTestemunhos && <RetirarDoEnvio envioId={e.id} sondagemId={t.sondagemId} codigo={t.codigo} />}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {e.retiradas.length > 0 && (
        <section className={cartao} aria-label="Histórico de retiradas">
          <h2 className="font-display text-app-card text-forest-ink">Retirados deste envio</h2>
          {!e.cancelamento && <p className="mt-1 text-app-body text-lichen">Imprima a guia de novo: a guia antiga ainda traz estas peças.</p>}
          <ul className="mt-2 divide-y divide-border-subtle">
            {e.retiradas.map((h) => (
              <li key={h.id} className="py-2">
                <p className="text-app-body text-forest-ink tnum">
                  <span className="font-semibold">{h.codigo}</span>, {h.caixa}. Camadas: {listaDeLetras(h.letras)}
                </p>
                <p className="text-app-label text-lichen wrap-break-word">
                  {h.porCancelamento ? "Saiu no cancelamento" : h.motivo}. {h.por}, {dataHora(h.em)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
