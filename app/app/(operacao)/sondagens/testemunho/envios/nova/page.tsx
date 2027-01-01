/** Tela — Montar envio de testemunhos ao laboratório (migration 0244): peças, caixas, destino e resumo antes de despachar. */

import Link from "next/link";
import { QuemResolveCadastro } from "@/components/cadastro/CadastrosPendentes";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { getActiveObraContext, podeEscreverConcessao } from "@/lib/auth";
import { hojeLocal } from "@/lib/domain/format";
import { listLaboratorios } from "@/lib/laboratorio/queries";
import { testemunhosParaEnvio } from "@/lib/testemunho/envio";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { MontarEnvio } from "./MontarEnvio";

export default async function MontarEnvioPage() {
  const { obraId, projetoId } = await getActiveObraContext();
  const pode = projetoId ? await podeEscreverConcessao(projetoId) : false;
  const [lista, laboratorios] = projetoId && pode ? await Promise.all([testemunhosParaEnvio(projetoId), listLaboratorios()]) : [null, []];
  const ativos = laboratorios.filter((l) => l.ativo);
  const cadastros = lista?.ok && ativos.length === 0 ? await cadastrosPendentes(obraId) : [];

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/sondagens/testemunho/envios" label="Envios ao laboratório" />
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Montar envio</h1>
        <p className="mt-1 text-app-body text-lichen max-w-2xl">
          Marque os testemunhos que vão em cada caixa. Cada um vai inteiro, com todas as camadas. O número da guia sai ao despachar.
        </p>
      </header>

      {!lista ? (
        <Cartao>
          <EmptyState
            titulo={projetoId ? "Seu papel só consulta os envios" : "Esta obra não está ligada a uma concessão"}
            descricao={projetoId ? "Quem despacha é o operador, o gestor ou o administrador." : "Escolha uma obra vinculada a um projeto de concessão no seletor do topo."}
          />
        </Cartao>
      ) : !lista.ok ? (
        <Cartao>
          <ErrorState titulo="Não foi possível carregar os testemunhos" descricao={lista.error} />
        </Cartao>
      ) : lista.testemunhos.length === 0 ? (
        <Cartao>
          <EmptyState
            titulo="Nenhum testemunho para enviar"
            descricao="Todos os testemunhos cadastrados já estão em algum envio, ou ainda não há testemunho nesta concessão."
            acao={
              <Link href="/sondagens?tipo=testemunho" className="btn btn-outline btn-sm inline-flex items-center min-h-[44px]">
                Ver testemunhos
              </Link>
            }
          />
        </Cartao>
      ) : ativos.length === 0 ? (
        <Cartao>
          <EmptyState
            titulo="Nenhum laboratório disponível"
            descricao="O envio precisa de um laboratório de destino ativo. Confira o cadastro de laboratórios ou atualize a página."
            acao={<QuemResolveCadastro pendencias={cadastros} obraId={obraId} tipo="nenhum_laboratorio" />}
          />
        </Cartao>
      ) : (
        <MontarEnvio
          hoje={hojeLocal()}
          laboratorios={ativos.map((l) => ({ id: l.id, nome: l.nome, local: [l.municipio, l.uf].filter(Boolean).join("/") }))}
          testemunhos={lista.testemunhos}
        />
      )}
    </div>
  );
}

function Cartao({ children }: { children: React.ReactNode }) {
  return <div className="rounded-card bg-section-registry elev-lattice">{children}</div>;
}
