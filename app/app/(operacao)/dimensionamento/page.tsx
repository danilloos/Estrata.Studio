/**
 * Tela — Listagem de Dimensionamento de Pavimento (T-68).
 */

import { CadastroFlutuante } from "@/components/ui/CadastroFlutuante";
import { requireUser, requireActiveObra } from "@/lib/auth";
import { listCamadaTipos, listDimensionamentos } from "@/lib/pavimento/queries";
import { DimensionamentoFormPanel } from "./DimensionamentoFormPanel";
import { DimensionamentoListagem } from "./DimensionamentoListagem";

export default async function DimensionamentoPage() {
  await requireUser();
  const obraId = await requireActiveObra();
  const [rows, tiposCatalogo] = await Promise.all([
    listDimensionamentos(obraId),
    listCamadaTipos(),
  ]);

  return (
    <div className="p-4 lg:p-6 max-w-[1200px] mx-auto space-y-5" data-testid="dimensionamento-page">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-sans font-bold text-forest-ink text-2xl">Dimensionamento</h1>
          <p className="text-app-body text-lichen mt-1">
            {rows.length} registro{rows.length === 1 ? "" : "s"} · Número N e camadas por trecho — cadastro manual, sem cálculo automático.
          </p>
        </div>
        {/* T-165 f3: cadastro flutuante com estado na URL (?novo=1); a rota
            /dimensionamento/novo virou redirect para cá. */}
        <CadastroFlutuante
          title="Novo dimensionamento"
          subtitle="Registre o resultado de um projeto estrutural já feito por fora (Número N + camadas) — o app não calcula dimensionamento, só guarda o dado."
          ctaLabel="+ Novo dimensionamento"
          testId="dimensionamento-cadastro"
        >
          <DimensionamentoFormPanel tiposCatalogo={tiposCatalogo} />
        </CadastroFlutuante>
      </header>
      <DimensionamentoListagem rows={rows} />
    </div>
  );
}
