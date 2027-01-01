/**
 * Tela — Jazidas e Pedreiras (Fase 5, plano dos 5 módulos).
 *
 * Design System: header padrão Studio (font-display
 * text-app-h1, D24 escala operacional), botão pílula D20, tokens Studio.
 */

import { ExportarPlanilhaIcon } from "@/components/icons/acao";
import { podeGerirJazida } from "@/lib/auth";
import { listJazidas } from "@/lib/jazida/queries";
import { listFornecedores } from "@/lib/fornecedor/queries";
import { listJazidasDashboard } from "@/lib/jazida_ciclo/queries";
import { JazidaListagem } from "./JazidaListagem";
import { JazidaFormPanel } from "./JazidaFormPanel";
import { JazidasPageTabs } from "./JazidasPageTabs";

export default async function JazidasPage() {
  const [jazidas, fornecedores, dashboardRows, podeCadastrar] = await Promise.all([
    listJazidas(),
    listFornecedores(),
    listJazidasDashboard(),
    podeGerirJazida(),
  ]);

  return (
    <div className="space-y-5 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">
            Jazidas e Pedreiras
          </h1>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            Catálogo da concessão — pontos de coleta, histórico de caracterização e
            exportação para o Estrata.studio (origens &amp; destinos).
          </p>
        </div>
        <a
          href="/api/jazidas/export"
          className="btn btn-outline btn-sm inline-flex shrink-0 items-center gap-2 disabled:opacity-60"
          data-testid="jazida-btn-export"
        >
          <ExportarPlanilhaIcon width={20} height={20} />
          Exportar Origens &amp; Destinos (.xlsx)
        </a>
        {/* T-165 f2: o cadastro sobe da aba "catálogo" para o header da
            página — a pílula fica no mesmo canto em todo o sistema, e não
            só quando a aba certa está ativa. */}
        {podeCadastrar && <JazidaFormPanel fornecedores={fornecedores} mode="create" />}
      </header>

      <JazidasPageTabs
        dashboard={{ jazidas: dashboardRows }}
        catalogo={
          <div className="space-y-5">
            <JazidaListagem rows={jazidas} />
          </div>
        }
      />
    </div>
  );
}
