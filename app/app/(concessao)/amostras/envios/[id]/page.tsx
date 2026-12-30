/** Tela — Um envio de amostras ao laboratório (migration 0254). É a página que o QR da guia abre, sem precisar de obra ativa. */

import Link from "next/link";
import { notFound } from "next/navigation";
import { ehSoLaboratorio, podeCancelarRemessa, requireUser } from "@/lib/auth";
import { lerEnvioAmostra } from "@/lib/amostra_campo/queries";
import { MATERIAL_ROTULO, rotuloOrigem } from "@/lib/domain/amostra/amostra";
import { formatDate } from "@/lib/domain/format";
import { dataHora } from "@/lib/domain/testemunho/extracao";
import { SeloAmostra } from "@/components/amostra/SeloAmostra";
import { ImprimirIcon } from "@/components/icons/acao";
import { BackLink } from "@/components/ui/BackLink";
import { DetailField } from "@/components/ui/DetailField";
import { ErrorState } from "@/components/ui/ErrorState";
import { CancelarEnvio } from "../../[id]/MudarAmostra";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cartao = "rounded-card bg-section-registry elev-lattice p-4 lg:p-5";

export default async function EnvioAmostraPage(props: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await props.params;
  if (!UUID.test(id)) notFound();
  const r = await lerEnvioAmostra(id);
  if (r.ok && !r.envio) notFound();
  if (!r.ok || !r.envio) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <ErrorState titulo="Não foi possível carregar o envio" descricao={r.ok ? "" : r.error} />
      </div>
    );
  }
  const e = r.envio;
  const nadaChegou = e.amostras.every((a) => a.recebimentoId === null);
  const [gestor, soLaboratorio] = await Promise.all([!e.cancelado && nadaChegou ? podeCancelarRemessa(e.projetoId) : false, ehSoLaboratorio()]);
  const lab = e.laboratorio;

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/amostras" label="Amostras" />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="font-display text-app-h1 text-forest-ink">Envio de amostras {e.codigo}</h1>
        {!e.cancelado && (
          <div className="flex flex-wrap gap-2">
            {gestor && <CancelarEnvio envioId={e.id} codigo={e.codigo} />}
            {!soLaboratorio && (
              <Link href={`/guias/amostra?envio=${e.id}`} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
                <ImprimirIcon aria-hidden="true" />
                Imprimir guia
              </Link>
            )}
          </div>
        )}
      </header>

      {e.cancelado && (
        <section className={cartao} aria-label="Cancelamento">
          <h2 className="font-display text-app-card text-forest-ink">Envio cancelado</h2>
          <p className="mt-1 text-app-body text-forest-ink wrap-break-word">{e.cancelado.motivo}</p>
          <p className="mt-1 text-app-label text-lichen">{dataHora(e.cancelado.em)}. As amostras voltaram para a lista de espera.</p>
          <p className="mt-1 text-app-label text-lichen tnum">Iam neste envio: {e.codigos.join(", ")}</p>
        </section>
      )}

      <section className={cartao} aria-label="Dados do envio">
        <dl className="grid gap-4 sm:grid-cols-3">
          {lab && <DetailField label="Laboratório de destino" value={lab.nome} sub={[lab.municipio, lab.uf].filter(Boolean).join("/")} />}
          <DetailField label="Data do envio" value={formatDate(e.dataEnvio)} />
          <DetailField label="Quem leva as amostras" value={e.transportadoPor} />
          {e.observacao && (
            <div className="sm:col-span-3">
              <DetailField label="Observação" value={e.observacao} multiline />
            </div>
          )}
        </dl>
      </section>

      {e.amostras.length > 0 && (
        <section className={cartao} aria-label="Amostras do envio">
          <h2 className="font-display text-app-card text-forest-ink">Amostras ({e.amostras.length})</h2>
          <p className="mt-1 text-app-body text-lichen">Abra cada amostra para registrar como ela chegou.</p>
          <ul className="mt-2 divide-y divide-border-subtle">
            {e.amostras.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
                <div className="min-w-0">
                  <Link href={`/amostras/${a.id}`} className="inline-flex min-h-[44px] items-center text-app-body font-semibold text-forest-ink tnum underline underline-offset-2">
                    {a.codigo}
                  </Link>
                  <p className="text-app-label text-lichen wrap-break-word">
                    {MATERIAL_ROTULO[a.material]}. {rotuloOrigem(a.material, a.origem)}: {a.local}
                  </p>
                </div>
                <SeloAmostra situacao={a.situacao} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
