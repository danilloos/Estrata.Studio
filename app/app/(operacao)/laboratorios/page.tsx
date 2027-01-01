/**
 * Tela — Listagem de Laboratórios (T-72).
 */

import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { LaboratorioFormPanel } from "./LaboratorioFormPanel";
import { listEmpreiteirasCRUD } from "@/lib/empreiteira/queries";
import { podeGerirLaboratorio, requireUser } from "@/lib/auth";
import { listLaboratorios } from "@/lib/laboratorio/queries";
import { LaboratorioListagem } from "./LaboratorioListagem";

export default async function LaboratoriosPage() {
  await requireUser();
  const [rows, empreiteiras, podeCadastrar] = await Promise.all([listLaboratorios(), listEmpreiteirasCRUD(), podeGerirLaboratorio()]);

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="laboratorios-page">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Laboratórios</h1>
          <p className="text-app-body text-lichen mt-1">
            {rows.length} cadastrado{rows.length === 1 ? "" : "s"}
          </p>
        </div>
        {/* T-165 f3: cadastro flutuante com estado na URL (?novo=1); a rota
            /laboratorios/novo virou redirect para cá. */}
        {podeCadastrar && (
          <CadastroFlutuante
            title="Novo laboratório"
            ctaLabel="+ Novo laboratório"
            testId="laboratorios-cadastro"
          >
            <LaboratorioFormPanel empreiteiras={empreiteiras} />
          </CadastroFlutuante>
        )}
      </header>
      <LaboratorioListagem rows={rows} />
    </div>
  );
}
