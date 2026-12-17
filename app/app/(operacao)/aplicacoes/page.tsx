import Link from "next/link";
import { getActiveObraContext, podeGerirAplicacao } from "@/lib/auth";
import {
  listAplicacoes,
  listAplicacoesGeoJson,
  listLotesForAplicacaoSelect,
  listPeriodosParaAplicacao,
} from "@/lib/trecho/aplicacao/queries";
import { listUsinas } from "@/lib/usina/queries";
import { parseAplicacaoFilters } from "@/lib/trecho/aplicacao/schema";
import { AplicacaoToolbar } from "./AplicacaoToolbar";
import { AplicacaoMapPanel } from "./AplicacaoMapPanel";
import { AplicacaoListagem } from "./AplicacaoListagem";
import { AplicacaoFormPanel } from "./AplicacaoFormPanel";
import { AplicacoesParaFecharAviso } from "./AplicacoesParaFecharAviso";
import { listAplicacoesParaFechar, listAplicacoesPendentes } from "@/lib/descarga/queries";
import { PendentesDoGestor } from "./PendentesDoGestor";
import { hojeLocal } from "@/lib/domain/format";

/**
 * T-28 — Mapa de Calor + Listagem + Cadastro de Aplicações CBUQ.
 *
 * Server Component:
 *   - Lê URL searchParams (dataInicio, dataFim, usinaId, motivo)
 *   - resolve contexto obra ativa
 *   - busca aplicações + KPIs + GeoJSON + usinas + lotes em paralelo
 *   - renderiza Toolbar + MapPanel (heatmap) + FormPanel + Listagem
 *
 * Pattern: pendencias/page.tsx (T-24 template canônico).
 *
 * Filtros no URL (shareable, SSR-friendly) — sem state client duplicado.
 * Estado do form é local no FormPanel (RHF + useTransition).
 */
export default async function AplicacoesPage(
  props: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
  }
) {
  const searchParams = await props.searchParams;
  const { obraId } = await getActiveObraContext();
  const filters = parseAplicacaoFilters(searchParams);
  // T-66: scan QR em /campo → ?loteId= pré-seleciona o lote no form (aberto).
  const loteIdInicial =
    typeof searchParams.loteId === "string" && searchParams.loteId
      ? searchParams.loteId
      : undefined;

  // 0204 (fatia 6): quem gere a aplicação cadastra à mão e decide os cadastros enviados pelo campo; os demais só consultam.
  const gere = await podeGerirAplicacao(obraId);
  const [{ rows, kpis }, geojson, usinas, lotes, paraFechar, periodos, pendentes] = await Promise.all([
    listAplicacoes(obraId, filters),
    listAplicacoesGeoJson(obraId, filters),
    listUsinas(obraId),
    listLotesForAplicacaoSelect(obraId),
    // T-250 6c (DECISÃO-92): abertas pela descarga em dias anteriores (destaque para fechar).
    listAplicacoesParaFechar(obraId, hojeLocal()),
    // T-272 F8: períodos de medição para o campo "Período" do cadastro.
    listPeriodosParaAplicacao(obraId),
    gere ? listAplicacoesPendentes(obraId, true) : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-4 p-4 lg:p-6 max-w-[1400px] mx-auto">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="font-sans font-bold text-forest-ink text-xl">
            Aplicação do CBUQ
          </h1>
          <p className="text-app-body text-lichen mt-0.5">
            Rastreio de aplicação de massa asfáltica em pista — mapa de calor por
            espessura + listagem completa.
          </p>
        </div>
        {/* T-95: /campo saiu do menu top-level (fluxo mobile-first genuíno,
            T-66 — QR/offline, não redundante com esta tela desktop) — link
            de saída explícito, mesmo padrão do "Análise do material" da NF-e. */}
        <Link
          href="/campo"
          className="min-h-11 flex items-center px-4 rounded-md border border-subtle bg-paper text-app-body font-semibold text-forest-ink hover:bg-parchment transition-colors shrink-0"
          data-testid="aplicacoes-link-modo-campo"
        >
          Abrir modo campo
        </Link>
        {/* T-165 f2: gatilho do cadastro no canto superior direito. */}
        {gere && (
          <AplicacaoFormPanel
            lotes={lotes}
            usinas={usinas}
            periodos={periodos}
            loteIdInicial={loteIdInicial}
            defaultOpen={Boolean(loteIdInicial)}
          />
        )}
      </header>

      <AplicacaoToolbar
        filters={filters}
        usinas={usinas}
        total={rows.length}
        kpis={kpis}
      />

      <PendentesDoGestor pendentes={pendentes} />

      <AplicacoesParaFecharAviso quantidade={paraFechar.length} />

      <AplicacaoMapPanel geojson={geojson} />

      <AplicacaoListagem rows={rows} />
    </div>
  );
}
