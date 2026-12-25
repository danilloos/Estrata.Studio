/**
 * Tela — Importar sondagens por planilha (SPECS §Sondagens §7, T-193 Task 9).
 * A concessão vem da obra ativa; o modelo é estático em /modelos.
 */

import { BaixarIcon } from "@/components/icons/acao";
import { getActiveObraContext, podeEscrever, SO_CONSULTA } from "@/lib/auth";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { ImportarSondagens } from "./ImportarSondagens";

export default async function ImportarSondagensPage() {
  const { projetoId, obraId } = await getActiveObraContext();
  const pode = await podeEscrever(obraId);

  return (
    <div className="mx-auto max-w-[1100px] space-y-5 p-4 lg:p-6">
      <BackLink href="/sondagens" label="Sondagens" />
      <header>
        <div className="pill-category inline-block">Acervo</div>
        <h1 className="mt-2.5 font-display text-app-h1 text-forest-ink">Importar sondagens</h1>
        <p className="mt-1 max-w-2xl text-app-body text-lichen">
          Preencha a planilha-modelo (abas LOCA, GEOL, ISPT, WSTG e CORE), envie e confira o relatório linha a linha antes de gravar.
          Furo com código já existente é atualizado.
        </p>
        <p className="mt-3">
          <a href="/modelos/modelo-sondagens.xlsx" download className="btn btn-outline btn-sm min-h-[44px] inline-flex items-center gap-2">
            <BaixarIcon width={20} height={20} />
            Baixar planilha-modelo (.xlsx)
          </a>
        </p>
      </header>

      {!pode ? (
        <p className="rounded-lg border border-subtle bg-paper p-4 text-app-body text-lichen" data-testid="so-consulta">
          {SO_CONSULTA}
        </p>
      ) : projetoId ? (
        <ImportarSondagens />
      ) : (
        <EmptyState
          titulo="Esta obra não está ligada a uma concessão"
          descricao="O acervo de sondagens é por concessão. Escolha uma obra vinculada a um projeto de concessão no seletor do topo."
        />
      )}
    </div>
  );
}
