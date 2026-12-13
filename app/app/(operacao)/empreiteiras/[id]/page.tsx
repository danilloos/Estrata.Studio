/**
 * Detalhe da empreiteira (T-250.2e, DECISÃO-75): dados cadastrais e a seção
 * "Obras habilitadas". O seletor de obras (e os botões Editar/Encerrar) vêm de
 * `obrasQuePossoGerir`, a mesma regra de `podeHabilitarEmpreiteira` (admin do cliente
 * OU `gestor_obra_ids`); as actions conferem de novo, obra a obra (SEC-5 item 4).
 */

import { notFound } from "next/navigation";
import { requireUser, listAccessibleObras, obrasQuePossoGerir } from "@/lib/auth";
import { getEmpreiteiraById } from "@/lib/empreiteira/queries";
import { listHabilitacoes } from "@/lib/empreiteira/habilitacao_queries";
import { ObrasHabilitadas } from "@/components/empreiteira/ObrasHabilitadas";
import { formatCnpj, hojeLocal } from "@/lib/domain/format";

export default async function EmpreiteiraDetalhePage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const empreiteira = await getEmpreiteiraById(id);
  if (!empreiteira) notFound();

  const [habilitacoes, obras] = await Promise.all([listHabilitacoes(id), listAccessibleObras()]);
  // Fonte única "obras que posso gerir" (a mesma regra de `podeHabilitarEmpreiteira` e da RLS).
  const obrasHabilitaveis = (await obrasQuePossoGerir(obras ?? [])).map((o) => ({ id: o.id, nome: o.nome }));

  return (
    <div className="p-4 lg:p-6 max-w-[900px] mx-auto space-y-6" data-testid="empreiteira-detalhe">
      <header>
        <h1 className="font-sans font-bold text-forest-ink text-2xl">{empreiteira.nome}</h1>
        <p className="text-app-body text-lichen mt-1">
          {empreiteira.cnpj ? formatCnpj(empreiteira.cnpj) : "Sem CNPJ"}
          {empreiteira.razao_social && empreiteira.razao_social !== empreiteira.nome ? ` · ${empreiteira.razao_social}` : ""}
        </p>
      </header>

      <ObrasHabilitadas
        empreiteiraId={id}
        habilitacoes={habilitacoes}
        obrasHabilitaveis={obrasHabilitaveis}
        hoje={hojeLocal()}
      />
    </div>
  );
}
