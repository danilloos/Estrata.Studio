/**
 * Tela — Listagem de Fornecedores (T-BrasilAPI).
 *
 * Server Component — busca fornecedores do tenant ativo e renderiza a
 * listagem. O "Novo fornecedor" leva ao form com lookup CNPJ.
 */

import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { FornecedorFormPanel } from "./FornecedorFormPanel";
import { requireUser } from "@/lib/auth";
import { listFornecedores } from "@/lib/fornecedor/queries";
import { FornecedorListagem } from "./FornecedorListagem";

export default async function FornecedoresPage() {
  await requireUser();
  const rows = await listFornecedores();

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="fornecedores-page">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-sans font-bold text-forest-ink text-2xl">Fornecedores</h1>
          <p className="text-app-body text-lichen mt-1">
            {rows.length} cadastrado{rows.length === 1 ? "" : "s"}
          </p>
        </div>
        {/* T-165 f3: cadastro flutuante com estado na URL (?novo=1); a rota
            /fornecedores/novo virou redirect para cá. */}
        <CadastroFlutuante
          title="Novo fornecedor"
          subtitle="Digite o CNPJ e clique em &quot;Buscar na Receita&quot; para auto-preencher os dados cadastrais automaticamente."
          ctaLabel="+ Novo fornecedor"
          testId="fornecedores-cadastro"
        >
          <FornecedorFormPanel />
        </CadastroFlutuante>
      </header>

      <FornecedorListagem rows={rows} />
    </div>
  );
}
