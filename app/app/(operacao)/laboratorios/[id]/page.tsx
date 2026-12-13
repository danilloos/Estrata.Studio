/**
 * Tela — Detalhe/edição de Laboratório (T-72).
 * Form de edição + habilitação por obra (toggle N:N).
 */

import { SoEscrita } from "@/lib/hooks/usePodeEscrever";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { requireUser } from "@/lib/auth";
import { getLaboratorioById, listObrasParaHabilitacao } from "@/lib/laboratorio/queries";
import { listEmpreiteirasCRUD } from "@/lib/empreiteira/queries";
import { LaboratorioFormPanel } from "../LaboratorioFormPanel";
import { ObraHabilitacaoPanel } from "./ObraHabilitacaoPanel";

export default async function LaboratorioDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const [laboratorio, empreiteiras, obras] = await Promise.all([
    getLaboratorioById(id),
    listEmpreiteirasCRUD(),
    listObrasParaHabilitacao(),
  ]);
  if (!laboratorio) notFound();

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="laboratorio-detalhe-page">
      <BackLink href="/laboratorios" label="Laboratórios" />

      <header>
        <h1 className="font-sans font-bold text-forest-ink text-2xl">{laboratorio.nome}</h1>
        {laboratorio.empreiteira_nome && (
          <p className="text-app-body text-lichen mt-1">
            Empreiteira: {laboratorio.empreiteira_nome}
          </p>
        )}
      </header>

      <div className="bg-paper border border-subtle rounded-lg p-6">
        <h2 className="font-sans font-bold text-forest-ink text-lg mb-4">
          Habilitação por obra
        </h2>
        <ObraHabilitacaoPanel
          laboratorioId={laboratorio.id}
          obras={obras}
          habilitadas={laboratorio.obras_habilitadas.map((o) => ({
            obra_id: o.obra_id,
            ativa: o.ativa,
          }))}
        />
      </div>

      <SoEscrita>
      <div className="bg-paper border border-subtle rounded-lg p-6">
        <h2 className="font-sans font-bold text-forest-ink text-lg mb-4">Editar cadastro</h2>
        <LaboratorioFormPanel laboratorio={laboratorio} empreiteiras={empreiteiras} />
      </div>
      </SoEscrita>
    </div>
  );
}
