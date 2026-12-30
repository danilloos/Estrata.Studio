/** Tela — Enviar amostras ao laboratório (migration 0254): marca as amostras, confere e despacha com o número da guia. */

import Link from "next/link";
import { getActiveObraContext, podeRegistrarAmostra } from "@/lib/auth";
import { listarAmostras } from "@/lib/amostra_campo/queries";
import { MATERIAL_ROTULO, rotuloOrigem } from "@/lib/domain/amostra/amostra";
import { hojeLocal } from "@/lib/domain/format";
import { dataHora } from "@/lib/domain/testemunho/extracao";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { EnviarAmostras } from "./EnviarAmostras";

export default async function EnviarAmostrasPage() {
  const { obraId, projetoId } = await getActiveObraContext();
  const pode = projetoId ? await podeRegistrarAmostra(obraId) : false;
  const lista = projetoId && pode ? await listarAmostras(projetoId) : null;
  const prontas = lista?.ok ? lista.amostras.filter((a) => a.situacao === "registrada") : [];

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/amostras" label="Amostras" />
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Enviar ao laboratório</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">Escolha o laboratório e marque as amostras que vão. O número da guia sai ao despachar.</p>
      </header>
      {!lista ? (
        <Cartao>
          <EmptyState
            titulo={projetoId ? "Seu papel só consulta as amostras" : "Esta obra não está ligada a uma concessão"}
            descricao={projetoId ? "Quem despacha é o campo ou o escritório da obra." : "Escolha uma obra vinculada a um projeto de concessão no seletor do topo."}
          />
        </Cartao>
      ) : !lista.ok ? (
        <Cartao>
          <ErrorState titulo="Não foi possível carregar as amostras" descricao={lista.error} />
        </Cartao>
      ) : prontas.length === 0 ? (
        <Cartao>
          <EmptyState
            titulo="Nenhuma amostra para enviar"
            descricao="Todas as amostras registradas já foram enviadas ou recebidas."
            acao={
              <Link href="/amostras/nova" className="btn btn-outline btn-sm inline-flex items-center min-h-[44px]">
                Registrar amostra
              </Link>
            }
          />
        </Cartao>
      ) : (
        <EnviarAmostras
          hoje={hojeLocal()}
          amostras={prontas.map((a) => ({
            id: a.id,
            codigo: a.codigo,
            laboratorioId: a.laboratorioId,
            laboratorio: a.laboratorio ?? "Laboratório sem nome no cadastro",
            detalhe: `${MATERIAL_ROTULO[a.material]}. ${rotuloOrigem(a.material, a.origem)}: ${a.local}. Colhida em ${dataHora(a.colhidaEm)}`,
            obra: a.obra,
          }))}
        />
      )}
    </div>
  );
}

function Cartao({ children }: { children: React.ReactNode }) {
  return <div className="rounded-card bg-section-registry elev-lattice">{children}</div>;
}
