/**
 * Tela — Usinas de Asfalto (T-BrasilAPI + T-98 item 3).
 * Dashboard: mapa das usinas + tabela com badges de saldo
 * (ligante t · RAP m³). Obra-scoped (requireActiveObra).
 */

import { redirect } from "next/navigation";
import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { UsinaFormPanel } from "./UsinaFormPanel";
import { listMembrosObra } from "@/lib/tarefa/queries";
import { requireUser, requireActiveObra, podeGerirUsina, podeVerRelatorios } from "@/lib/auth";
import { AVISO_SEM_ACESSO_TELA } from "@/lib/home/schema";
import { listUsinasCRUD, listUsinasDisponiveis } from "@/lib/usina/queries";
import { UsinasDoClienteLigar } from "./UsinasDoClienteLigar";
import { listUsinasEstoque } from "@/lib/mapas/queries";
import { getProducaoAplicacaoMensal, getRelatorioCapMensal } from "@/lib/bi/queries";
import { getUsinagemKpis } from "@/lib/lote/queries";
import { ProducaoAplicacaoChart } from "@/components/bi/ProducaoAplicacaoChart";
import { RelatorioCapTable } from "@/components/bi/RelatorioCapTable";
import { UsinaListagem } from "./UsinaListagem";
import { UsinaMapPanel } from "./UsinaMapPanel";
import { UsinagemKpiCards } from "./UsinagemKpiCards";

export default async function UsinasPage() {
  await requireUser();
  const obraId = await requireActiveObra();
  // O saldo de ligante é conta feita com as notas (0248): quem não as lê veria saldo negativo falso.
  if (!(await podeVerRelatorios(obraId))) redirect(`/home?aviso=${AVISO_SEM_ACESSO_TELA}`);
  // T-250: mesma função das actions (SEC-5.4) — esconde o que a RLS já recusaria.
  const podeGerir = await podeGerirUsina(obraId);
  const [rows, disponiveis, estoques, biMensal, usinagemKpis, relatorioCap, membros] = await Promise.all([
    listUsinasCRUD(obraId),
    podeGerir ? listUsinasDisponiveis(obraId) : Promise.resolve([]),
    listUsinasEstoque(obraId),
    getProducaoAplicacaoMensal(obraId),
    getUsinagemKpis(obraId),
    getRelatorioCapMensal(obraId),
    listMembrosObra(obraId),
  ]);

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="usinas-page">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Usinas de Asfalto</h1>
          <p className="text-app-body text-lichen mt-1">
            {rows.length} cadastrada{rows.length === 1 ? "" : "s"} nesta obra · saldos de
            ligante (t) e RAP (m³) por usina
          </p>
        </div>
        {/* T-165 f3: cadastro flutuante com estado na URL (?novo=1); a rota
            /usinas/novo virou redirect para cá. */}
        {podeGerir && (
          <CadastroFlutuante
            title="Nova usina"
            subtitle="Digite o CNPJ e clique em &quot;Buscar na Receita&quot; para auto-preencher. O CEP da empresa alimenta latitude/longitude para o mapa de calor."
            ctaLabel="+ Nova usina"
            testId="usinas-cadastro"
          >
            <UsinaFormPanel membros={membros} />
          </CadastroFlutuante>
        )}
      </header>

      <UsinagemKpiCards kpis={usinagemKpis} />

      <UsinaMapPanel usinas={estoques} />

      <UsinaListagem rows={rows} estoques={estoques} podeGerir={podeGerir} />

      {podeGerir && <UsinasDoClienteLigar usinas={disponiveis} />}

      <ProducaoAplicacaoChart rows={biMensal} />

      <RelatorioCapTable rows={relatorioCap} />
    </div>
  );
}
