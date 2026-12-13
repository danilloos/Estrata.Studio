/**
 * Tela — Detalhe/edição de Dimensionamento de Pavimento (T-68).
 */

import { SoEscrita } from "@/lib/hooks/usePodeEscrever";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { requireUser, requireActiveObra } from "@/lib/auth";
import { getDimensionamentoById, listCamadaTipos } from "@/lib/pavimento/queries";
import { TRECHO_SENTIDO_LABEL, TRECHO_PISTA_LABEL, TRECHO_FAIXA_LABEL } from "@/lib/trecho/status";
import { DimensionamentoFormPanel } from "../DimensionamentoFormPanel";

export default async function DimensionamentoDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser();
  await requireActiveObra();
  const { id } = await params;
  const [dimensionamento, tiposCatalogo] = await Promise.all([
    getDimensionamentoById(id),
    listCamadaTipos(),
  ]);
  if (!dimensionamento) notFound();

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="dimensionamento-detalhe-page">
      <BackLink href="/dimensionamento" label="Dimensionamento" />

      <header>
        <h1 className="font-sans font-bold text-forest-ink text-2xl">
          {dimensionamento.rodovia} · KM {dimensionamento.km_inicial}–{dimensionamento.km_final}
        </h1>
        <p className="text-app-body text-lichen mt-1">
          {TRECHO_SENTIDO_LABEL[dimensionamento.sentido]} · {TRECHO_PISTA_LABEL[dimensionamento.pista]} ·{" "}
          {TRECHO_FAIXA_LABEL[dimensionamento.faixa]}
        </p>
      </header>

      <SoEscrita>
      <div className="bg-paper border border-subtle rounded-lg p-6">
        <h2 className="font-sans font-bold text-forest-ink text-lg mb-4">Editar cadastro</h2>
        <DimensionamentoFormPanel tiposCatalogo={tiposCatalogo} dimensionamento={dimensionamento} />
      </div>
      </SoEscrita>
    </div>
  );
}
