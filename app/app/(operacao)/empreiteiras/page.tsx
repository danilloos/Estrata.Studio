/**
 * Tela — Listagem de Empreiteiras (T-BrasilAPI).
 */

import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { EmpreiteiraFormPanel } from "./EmpreiteiraFormPanel";
import { autorizar, podeAdministrar, requireUser } from "@/lib/auth";
import { listEmpreiteirasCRUD } from "@/lib/empreiteira/queries";
import { EmpreiteiraListagem } from "./EmpreiteiraListagem";

export default async function EmpreiteirasPage() {
  await requireUser();
  const rows = await listEmpreiteirasCRUD();
  // Só o admin do cliente grava (policy empreiteira_write); mesma função da action.
  const podeCadastrar = podeAdministrar(await autorizar());

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="empreiteiras-page">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-sans font-bold text-forest-ink text-2xl">Empreiteiras</h1>
          <p className="text-app-body text-lichen mt-1">
            {rows.length} cadastrada{rows.length === 1 ? "" : "s"}
          </p>
        </div>
        {/* T-165 f3: cadastro flutuante com estado na URL (?novo=1); a rota
            /empreiteiras/novo virou redirect para cá. */}
        {podeCadastrar && (
          <CadastroFlutuante
            title="Nova empreiteira"
            subtitle="Digite o CNPJ e clique em &quot;Buscar na Receita&quot; para auto-preencher."
            ctaLabel="+ Nova empreiteira"
            testId="empreiteiras-cadastro"
          >
            <EmpreiteiraFormPanel />
          </CadastroFlutuante>
        )}
      </header>
      <EmpreiteiraListagem rows={rows} />
    </div>
  );
}
