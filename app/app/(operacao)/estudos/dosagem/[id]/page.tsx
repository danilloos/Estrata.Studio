import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { podeAprovarDosagem, requireUser } from "@/lib/auth";
import { getDosagemById } from "@/lib/projeto_dosagem/queries";
import { formatPercent } from "@/lib/domain/format";
import { dosagemSoLeitura, MSG_DOSAGEM_SO_LEITURA } from "@/lib/projeto_dosagem/status";
import { listLigantesCatalogo, listMateriaisPetreos } from "@/lib/insumo/queries";
import { listJazidasForSelect } from "@/lib/jazida/queries";
import { DosagemFormPanel } from "../DosagemFormPanel";
import { DosagemStatusActions } from "../DosagemStatusActions";
import { RecalcularFichasDoTraco } from "../RecalcularFichasDoTraco";
import { curvaCompleta } from "@/lib/projeto_dosagem/curva";

export default async function DosagemDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const dosagem = await getDosagemById(id);
  if (!dosagem) notFound();
  const podeAprovar = await podeAprovarDosagem();

  const [ligantes, materiaisPetreos, origens] = await Promise.all([
    listLigantesCatalogo(),
    listMateriaisPetreos(),
    listJazidasForSelect(),
  ]);

  return (
    <div
      className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5"
      data-testid="dosagem-detalhe-page"
    >
      <BackLink href="/estudos" label="Estudos" />
      <h1 className="font-sans font-bold text-forest-ink text-2xl">
        {dosagem.numero} {dosagem.tipo_ligante ? `· ${dosagem.tipo_ligante}` : ""}
      </h1>

      <p className="text-app-body text-lichen" data-testid="dosagem-detalhe-meta">
        {dosagem.faixa ? `Faixa ${dosagem.faixa}` : ""}
        {` · Teor ligante: ${formatPercent(dosagem.teor_ligante_alvo, 1)}`}
        {` · Teor RAP: ${formatPercent(dosagem.teor_rap_alvo, 1)}`}
        {dosagem.temperatura_alvo != null
          ? ` · Temperatura alvo: ${dosagem.temperatura_alvo} °C`
          : ""}
      </p>

      <DosagemStatusActions dosagem={dosagem} podeAprovar={podeAprovar} />

      {/* T-245: com a curva completa, o traço pode recalcular as fichas que o usam. */}
      {curvaCompleta(dosagem.curva) && <RecalcularFichasDoTraco dosagemId={dosagem.id} />}

      {dosagemSoLeitura(dosagem.status) ? (
        <p
          className="bg-paper border border-subtle rounded-lg p-6 text-app-body text-lichen"
          data-testid="dosagem-so-leitura"
        >
          {MSG_DOSAGEM_SO_LEITURA}
        </p>
      ) : (
        <div className="bg-paper border border-subtle rounded-lg p-6">
          <DosagemFormPanel
            ligantes={ligantes}
            materiaisPetreos={materiaisPetreos}
            origens={origens}
            dosagem={dosagem}
            defaultOpen
          />
        </div>
      )}
    </div>
  );
}
