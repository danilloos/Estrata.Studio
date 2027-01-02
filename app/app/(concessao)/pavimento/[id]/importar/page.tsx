import { notFound } from "next/navigation";
import { podeEscreverConcessao, requireUser, SO_CONSULTA } from "@/lib/auth";
import { getCampanha, type CampanhaPavimento } from "@/lib/pavimento/monitoracao/queries";
import { ehUuid } from "@/lib/pavimento/monitoracao/schema";
import { BackLink } from "@/components/ui/BackLink";
import { ErrorState } from "@/components/ui/ErrorState";
import { BaixarModelos } from "../../BaixarModelos";
import { ImportarCarga } from "./ImportarCarga";

/**
 * `/pavimento/[id]/importar` — envio da planilha de leituras da campanha. Só quem escreve na concessão da campanha
 * importa (mesma função da action); quem só consulta recebe o aviso e nenhum controle.
 */
export default async function ImportarPagina({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  if (!ehUuid(id)) notFound();

  let campanha: CampanhaPavimento | null = null;
  let falhou = false;
  try {
    campanha = await getCampanha(id);
  } catch {
    falhou = true;
  }
  if (!falhou && !campanha) notFound();

  if (falhou || !campanha) {
    return (
      <div className="mx-auto max-w-[900px] space-y-5 p-4 lg:p-6">
        <BackLink href={`/pavimento/${id}`} label="Campanha" />
        <div className="rounded-card bg-paper elev-lattice">
          <ErrorState titulo="Não foi possível ler a campanha" descricao="Nada foi alterado. Recarregue a página; se continuar, avise o suporte." />
        </div>
      </div>
    );
  }

  const pode = await podeEscreverConcessao(campanha.projeto_id);

  return (
    <div className="mx-auto max-w-[900px] space-y-5 p-4 lg:p-6" data-testid="pavimento-importar">
      <BackLink href={`/pavimento/${campanha.id}`} label={campanha.nome} />
      <header>
        <h1 className="font-display text-app-h1 text-forest-ink">Importar leituras</h1>
        <p className="mt-1 max-w-2xl text-app-body text-lichen">
          Envie a planilha preenchida no formato do sistema. Antes de gravar, você confere o que foi entendido.
        </p>
      </header>

      <BaixarModelos />

      {pode ? (
        <ImportarCarga campanhaId={campanha.id} />
      ) : (
        <p role="note" className="rounded-input bg-status-warn-bg px-3 py-2 text-app-body text-status-warn-text">
          {SO_CONSULTA}
        </p>
      )}
    </div>
  );
}
