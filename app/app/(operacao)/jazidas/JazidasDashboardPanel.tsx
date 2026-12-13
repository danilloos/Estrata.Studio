"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { KpiCard } from "@/components/ui/KpiCard";
import { StatusBadge, type StatusBadgeStatus } from "@/components/ui/StatusBadge";
import {
  ACAO_RECOMENDADA_LABEL,
  CONCLUSAO_VIABILIDADE_LABEL,
} from "@/lib/domain/jazida_catalogo";
import { PONTO_ETAPAS, PONTO_ETAPA_LABEL, type PontoEtapa } from "@/lib/jazida/schema";
import type { JazidaDashboardRow } from "@/lib/jazida_ciclo/schema";
import {
  contarPorConclusao,
  filtrarJazidasDashboard,
  type FiltroConclusao,
  type FiltrosDashboard,
} from "@/lib/jazida_ciclo/dashboard";
import { JazidasMapaGerencial } from "./JazidasMapaGerencial";

/**
 * JazidasDashboardPanel (T-124) — dashboard gerencial sobre o resultado de
 * `listJazidasDashboard`: mapa colorido por conclusão + KPIs + filtros +
 * tabela decisória com ação recomendada (spec BD GPV §14).
 *
 * Filtro e agregação são funções puras (`lib/jazida_ciclo/dashboard.ts`),
 * testadas isoladamente — este componente só amarra estado de UI a elas.
 */
export interface JazidasDashboardPanelProps {
  jazidas: JazidaDashboardRow[];
}

const CONCLUSAO_TONE: Readonly<Record<FiltroConclusao, StatusBadgeStatus>> = Object.freeze({
  viavel: "conforme",
  viavel_com_restricoes: "atencao",
  inviavel: "bloqueado",
  inconclusiva: "pendente",
  sem_analise: "nao_iniciada",
});

const CONCLUSAO_KPI_LABEL: Readonly<Record<FiltroConclusao, string>> = Object.freeze({
  viavel: "Viáveis",
  viavel_com_restricoes: "Viáveis c/ restrições",
  inviavel: "Inviáveis",
  inconclusiva: "Inconclusivas",
  sem_analise: "Sem análise",
});

export function JazidasDashboardPanel({ jazidas }: JazidasDashboardPanelProps) {
  const [etapa, setEtapa] = useState<PontoEtapa | "">("");
  const [conclusao, setConclusao] = useState<FiltroConclusao | "">("");
  const [municipio, setMunicipio] = useState("");
  const [rodovia, setRodovia] = useState("");

  const contagem = useMemo(() => contarPorConclusao(jazidas), [jazidas]);

  const filtros: FiltrosDashboard = {
    etapa: etapa || undefined,
    conclusao: conclusao || undefined,
    municipio: municipio || undefined,
    rodovia: rodovia || undefined,
  };
  const filtradas = useMemo(
    () => filtrarJazidasDashboard(jazidas, filtros),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [jazidas, etapa, conclusao, municipio, rodovia]
  );

  return (
    <section className="space-y-4" aria-label="Dashboard gerencial de jazidas" data-testid="jazidas-dashboard">
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {(Object.keys(CONCLUSAO_KPI_LABEL) as FiltroConclusao[]).map((k) => (
          <div key={k} data-testid={`kpi-${k}`}>
            <KpiCard
              label={CONCLUSAO_KPI_LABEL[k]}
              value={contagem[k]}
              size="sm"
              valorAnimado={contagem[k]}
            />
          </div>
        ))}
      </div>

      <JazidasMapaGerencial jazidas={filtradas} />

      <div className="rounded-card bg-paper elev-lattice p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5">
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Etapa
          <select
            value={etapa}
            onChange={(e) => setEtapa(e.target.value as PontoEtapa | "")}
            data-testid="filtro-etapa"
            className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
          >
            <option value="">Todas</option>
            {PONTO_ETAPAS.map((et) => (
              <option key={et} value={et}>
                {PONTO_ETAPA_LABEL[et]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Conclusão
          <select
            value={conclusao}
            onChange={(e) => setConclusao(e.target.value as FiltroConclusao | "")}
            data-testid="filtro-conclusao"
            className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
          >
            <option value="">Todas</option>
            {(Object.keys(CONCLUSAO_KPI_LABEL) as FiltroConclusao[]).map((k) => (
              <option key={k} value={k}>
                {CONCLUSAO_KPI_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Município
          <input
            type="text"
            value={municipio}
            onChange={(e) => setMunicipio(e.target.value)}
            data-testid="filtro-municipio"
            className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
          />
        </label>
        <label className="flex flex-col gap-1 text-app-label text-lichen">
          Rodovia
          <input
            type="text"
            value={rodovia}
            onChange={(e) => setRodovia(e.target.value)}
            data-testid="filtro-rodovia"
            className="border border-data rounded-input px-2 py-1.5 text-app-body text-forest-ink"
          />
        </label>
      </div>

      {filtradas.length === 0 ? (
        <div className="rounded-card bg-paper elev-lattice p-6 text-center">
          <p className="text-app-body text-lichen">Nenhuma jazida encontrada para os filtros.</p>
        </div>
      ) : (
        <div className="rounded-card bg-paper elev-lattice overflow-x-auto">
          <table className="w-full text-app-body">
            <thead>
              <tr className="border-b border-subtle text-app-label text-lichen uppercase tracking-[0.06em]">
                <th className="text-left px-3 py-2">Código</th>
                <th className="text-left px-3 py-2">Local</th>
                <th className="text-left px-3 py-2">Etapa</th>
                <th className="text-left px-3 py-2">Nota</th>
                <th className="text-left px-3 py-2">Conclusão</th>
                <th className="text-left px-3 py-2">Ação recomendada</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-subtle">
              {filtradas.map((j) => (
                <tr key={j.id}>
                  <td className="px-3 py-2">
                    <Link
                      href={`/jazidas/${j.id}`}
                      className="text-forest-ink font-semibold underline-offset-2 hover:underline"
                    >
                      {j.codigo}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-lichen">
                    {[j.municipio, j.uf].filter(Boolean).join(" · ") || "—"}
                    {j.rodovia ? ` · ${j.rodovia}` : ""}
                  </td>
                  <td className="px-3 py-2 text-lichen">
                    {j.etapa_atual ? PONTO_ETAPA_LABEL[j.etapa_atual] : "Não iniciada"}
                  </td>
                  <td className="px-3 py-2 text-forest-ink tnum">
                    {j.nota !== null ? j.nota.toLocaleString("pt-BR", { minimumFractionDigits: 1 }) : "—"}
                  </td>
                  <td className="px-3 py-2">
                    <StatusBadge
                      status={CONCLUSAO_TONE[j.conclusao_viabilidade ?? "sem_analise"]}
                      label={
                        j.conclusao_viabilidade
                          ? CONCLUSAO_VIABILIDADE_LABEL[j.conclusao_viabilidade]
                          : "Sem análise"
                      }
                    />
                  </td>
                  <td className="px-3 py-2 text-lichen">
                    {j.acao_recomendada ? ACAO_RECOMENDADA_LABEL[j.acao_recomendada] : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
