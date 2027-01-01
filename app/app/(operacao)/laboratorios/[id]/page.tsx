/**
 * Tela — Detalhe/edição de Laboratório (T-72).
 * Form de edição + habilitação por obra (toggle N:N).
 */

import { notFound } from "next/navigation";
import { BackLink } from "@/components/ui/BackLink";
import { CadastroLeitura } from "@/components/ui/CadastroLeitura";
import { autorizar, obrasQuePossoGerir, podeAdministrarCliente, podeGerirLaboratorio, requireUser } from "@/lib/auth";
import { findEntryByTipo } from "@/lib/domain/ensaio_catalogo";
import { formatCnpj } from "@/lib/domain/format";
import { LABORATORIO_TIPO_DONO_LABEL } from "@/lib/laboratorio/schema";
import { getLaboratorioById, listObrasParaHabilitacao, listResponsaveis } from "@/lib/laboratorio/queries";
import { listEmpreiteirasCRUD } from "@/lib/empreiteira/queries";
import { LaboratorioFormPanel } from "../LaboratorioFormPanel";
import { ObraHabilitacaoPanel } from "./ObraHabilitacaoPanel";
import { ResponsaveisPanel } from "./ResponsaveisPanel";

export default async function LaboratorioDetalhePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const [laboratorio, empreiteiras, obras, responsaveis, ctx, podeGerir] = await Promise.all([
    getLaboratorioById(id),
    listEmpreiteirasCRUD(),
    listObrasParaHabilitacao(),
    listResponsaveis(id),
    autorizar(),
    podeGerirLaboratorio(),
  ]);
  if (!laboratorio) notFound();
  const podeMudar = (await obrasQuePossoGerir(obras)).map((o) => o.id);

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="laboratorio-detalhe-page">
      <BackLink href="/laboratorios" label="Laboratórios" />

      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">{laboratorio.nome}</h1>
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
          podeMudar={podeMudar}
        />
      </div>

      <div className="bg-paper border border-subtle rounded-lg p-6" data-testid="laboratorio-responsaveis">
        <h2 className="font-sans font-bold text-forest-ink text-lg mb-4">Laboratorista responsável</h2>
        <ResponsaveisPanel laboratorioId={laboratorio.id} pessoas={responsaveis} podeMarcar={podeAdministrarCliente(ctx)} />
      </div>

      <div className="bg-paper border border-subtle rounded-lg p-6">
        <h2 className="font-sans font-bold text-forest-ink text-lg mb-4">{podeGerir ? "Editar cadastro" : "Cadastro"}</h2>
        {podeGerir ? (
          <LaboratorioFormPanel laboratorio={laboratorio} empreiteiras={empreiteiras} />
        ) : (
          <CadastroLeitura
            quemEdita="Só o administrador ou o gestor edita este cadastro."
            campos={[
              ["CNPJ", laboratorio.cnpj && formatCnpj(laboratorio.cnpj)],
              ["Vínculo", LABORATORIO_TIPO_DONO_LABEL[laboratorio.tipo_dono]],
              ["Endereço", laboratorio.endereco],
              ["Município", [laboratorio.municipio, laboratorio.uf].filter(Boolean).join(" · ")],
              ["Contato", laboratorio.contato_nome],
              ["E-mail", laboratorio.contato_email],
              ["Telefone", laboratorio.contato_tel],
              ["Ensaios", laboratorio.tipos_ensaio.map((t) => findEntryByTipo(t)?.label ?? t).join(", ")],
            ]}
          />
        )}
      </div>
    </div>
  );
}
