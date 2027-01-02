import { getActiveObraContext, podeVerValor } from "@/lib/auth";
import { CadastrosPendentes } from "@/components/cadastro/CadastrosPendentes";
import { cadastrosPendentes } from "@/lib/cadastro/pendentes";
import { listPeriodosMedicao } from "@/lib/trecho/periodo/queries";
import { listEmpreiteirasForProducaoSelect } from "@/lib/empreiteira/queries";
import { PeriodoListagem } from "./PeriodoListagem";
import { NovoPeriodoPanel } from "./NovoPeriodoPanel";

/**
 * T-29 — Listagem de Períodos de Medição (step 1).
 *
 * Server Component:
 *   - resolve contexto obra ativa
 *   - busca periodos (com JOIN empreiteira + count etapas)
 *   - renderiza header + PeriodoListagem (clicável → /producao/[id])
 *
 * Pattern: pendencias/page.tsx (T-24) + lotes/page.tsx (T-15).
 *
 * Step 2 (detalhe do período) vive em `/producao/[periodoId]/page.tsx`.
 */
export default async function ProducaoPage() {
  const { obraId } = await getActiveObraContext();
  const verValor = await podeVerValor(obraId);
  const [periodos, empreiteiras] = await Promise.all([
    listPeriodosMedicao(obraId, verValor),
    listEmpreiteirasForProducaoSelect(obraId),
  ]);
  const cadastros = empreiteiras.length === 0 ? await cadastrosPendentes(obraId) : [];

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      {/* T-165 f3: pílula de cadastro no canto superior direito. */}
      <header className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Produção</h1>
          <p className="text-app-body text-lichen mt-0.5">
            Lançamento de produção por período de medição — segregado por etapa de
            serviço (base, sub-base, capa asfáltica, etc.). Clique num período
            aberto para lançar produções.
          </p>
        </div>
        <NovoPeriodoPanel empreiteiras={empreiteiras} />
      </header>

      <CadastrosPendentes pendencias={cadastros} obraId={obraId} tipos={["sem_empreiteira"]} />
      <PeriodoListagem rows={periodos} podeVerValor={verValor} />
    </div>
  );
}
