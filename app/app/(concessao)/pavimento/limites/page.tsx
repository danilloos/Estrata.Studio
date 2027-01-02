import { autorizar, getActiveObraContext, podeAdministrarCliente, requireUser } from "@/lib/auth";
import { listLimites, type LimitePavimento } from "@/lib/pavimento/monitoracao/queries";
import { BackLink } from "@/components/ui/BackLink";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { LimitePanel } from "./LimitePanel";
import { LimitesTabela } from "./LimitesTabela";

/**
 * `/pavimento/limites` — limites que a monitoração usa para dizer se um segmento atende. Todos consultam;
 * só o administrador do cliente cadastra e edita (`podeAdministrarCliente`, a mesma função da action).
 */
export default async function LimitesPagina() {
  await requireUser();
  const { projetoId } = await getActiveObraContext();
  const podeEditar = podeAdministrarCliente(await autorizar());

  let limites: LimitePavimento[] | null = null;
  if (projetoId) {
    try {
      limites = await listLimites(projetoId);
    } catch {
      limites = null;
    }
  }

  return (
    <div className="mx-auto max-w-[1200px] space-y-5 p-4 lg:p-6" data-testid="pavimento-limites-page">
      <BackLink href="/pavimento" label="Monitoração do pavimento" />
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Limites da monitoração do pavimento</h1>
          <p className="mt-1 max-w-2xl text-app-body text-lichen">
            Cada limite diz até quanto um parâmetro pode ir em um segmento para ele atender. Segmento sem limite vigente aparece como &ldquo;Sem limite&rdquo;.
          </p>
          {!podeEditar && (
            <p className="mt-1 max-w-2xl text-app-body text-lichen">Só o administrador do cliente cadastra e edita limites.</p>
          )}
        </div>
        {podeEditar && projetoId && <LimitePanel />}
      </header>

      {!projetoId ? (
        <div className="rounded-card bg-paper elev-lattice">
          <EmptyState
            titulo="Esta obra não está ligada a uma concessão"
            descricao="Os limites são por concessão. Escolha, no seletor do topo, uma obra vinculada a uma concessão."
          />
        </div>
      ) : limites === null ? (
        <div className="rounded-card bg-paper elev-lattice">
          <ErrorState titulo="Não foi possível ler os limites" descricao="Nada foi alterado. Recarregue a página; se continuar, avise o suporte." />
        </div>
      ) : limites.length === 0 ? (
        <div className="rounded-card bg-paper elev-lattice">
          <EmptyState
            titulo="Nenhum limite cadastrado"
            descricao={
              podeEditar
                ? "Sem limite cadastrado, todo segmento aparece como “Sem limite”. Cadastre o primeiro limite em “Novo limite”."
                : "Sem limite cadastrado, todo segmento aparece como “Sem limite”. Peça ao administrador do cliente para cadastrar os limites."
            }
          />
        </div>
      ) : (
        <LimitesTabela limites={limites} podeEditar={podeEditar} />
      )}
    </div>
  );
}
