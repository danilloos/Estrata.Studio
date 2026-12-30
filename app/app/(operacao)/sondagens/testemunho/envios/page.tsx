/**
 * Tela — Envios de testemunhos ao laboratório (migration 0244).
 *
 * Lista dos envios da concessão. Quem escreve na concessão monta um envio novo; os outros papéis do escritório só consultam.
 */

import Link from "next/link";
import { getActiveObraContext, podeEscreverConcessao } from "@/lib/auth";
import { listarEnvios } from "@/lib/testemunho/envio";
import { NovoIcon } from "@/components/icons/acao";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { TabelaEnvios } from "./TabelaEnvios";

const NOVO = "/sondagens/testemunho/envios/nova";

export default async function EnviosTestemunhoPage() {
  const { projetoId } = await getActiveObraContext();

  if (!projetoId) {
    return (
      <div className="p-4 lg:p-6 max-w-[1400px] mx-auto">
        <EmptyState
          titulo="Esta obra não está ligada a uma concessão"
          descricao="Os envios de testemunhos são por concessão. Escolha uma obra vinculada a um projeto de concessão no seletor do topo."
        />
      </div>
    );
  }

  const [podeDespachar, lista] = await Promise.all([podeEscreverConcessao(projetoId), listarEnvios(projetoId)]);
  const novo = (
    <Link href={NOVO} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
      <NovoIcon aria-hidden="true" />
      Montar envio
    </Link>
  );

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <BackLink href="/sondagens" label="Sondagens" />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Envios ao laboratório</h1>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            Monte as caixas com os testemunhos extraídos, despache e imprima a guia que acompanha as peças.
          </p>
        </div>
        {podeDespachar && novo}
      </header>

      {!lista.ok ? (
        <div className="rounded-card bg-section-registry elev-lattice">
          <ErrorState titulo="Não foi possível carregar os envios" descricao={lista.error} />
        </div>
      ) : lista.envios.length === 0 ? (
        <div className="rounded-card bg-section-registry elev-lattice">
          <EmptyState
            titulo="Nenhum envio ainda"
            descricao={podeDespachar ? "Escolha os testemunhos extraídos e o laboratório para despachar o primeiro." : "Quem despacha é o operador, o gestor ou o administrador."}
            acao={podeDespachar ? novo : undefined}
          />
        </div>
      ) : (
        <TabelaEnvios envios={lista.envios} />
      )}
    </div>
  );
}
