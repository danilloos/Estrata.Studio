/**
 * Tela — Listagem de Equipamentos (T-69).
 */

import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { EquipamentoFormPanel } from "./EquipamentoFormPanel";
import { podeGerirEquipamento, requireUser } from "@/lib/auth";
import { listEquipamentos } from "@/lib/equipamento/queries";
import { EquipamentoListagem } from "./EquipamentoListagem";

export default async function EquipamentosPage() {
  await requireUser();
  const [rows, podeCadastrar] = await Promise.all([listEquipamentos(), podeGerirEquipamento()]);

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="equipamentos-page">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Equipamentos</h1>
          <p className="text-app-body text-lichen mt-1">
            {rows.length} cadastrado{rows.length === 1 ? "" : "s"}
          </p>
        </div>
        {/* T-165 f3: cadastro flutuante com estado na URL (?novo=1); a rota
            /equipamentos/novo virou redirect para cá. */}
        {podeCadastrar && (
          <CadastroFlutuante
            title="Novo equipamento"
            subtitle="O código de cadastro (usado no QR de conferência) é gerado automaticamente ao salvar."
            ctaLabel="+ Novo equipamento"
            testId="equipamentos-cadastro"
          >
            <EquipamentoFormPanel />
          </CadastroFlutuante>
        )}
      </header>
      <EquipamentoListagem rows={rows} />
    </div>
  );
}
