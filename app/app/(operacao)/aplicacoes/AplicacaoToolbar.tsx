"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { LimparFiltrosIcon } from "@/components/icons/acao";
import { useMemo } from "react";
import { DateRangePicker } from "@/components/ui/DateRangePicker";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { KpiCard } from "@/components/ui/KpiCard";
import {
  MOTIVO_APLICACAO_FILTER_OPTIONS,
  rotuloAreaTotal,
  type AplicacaoFilters,
  type AplicacaoKpis,
  type MotivoAplicacaoFilterValue,
} from "@/lib/trecho/aplicacao/schema";
import { type UsinaOption } from "@/lib/usina/schema";
import {
  formatEspessura,
  formatMassa,
} from "@/lib/trecho/format";

/**
 * AplicacaoToolbar (T-28)
 *
 * Filtros URL-driven (shareable, SSR-friendly):
 *   - DateRangePicker → ?dataInicio=YYYY-MM-DD&dataFim=YYYY-MM-DD
 *   - Select usina   → ?usinaId=<uuid>
 *   - SegmentedControl motivo → ?motivo=<motivo>
 *
 * Mudanças aplicam via `router.push()` com searchParams reconstruído —
 * sem state client duplicado (a página refaz fetch SSR quando URL muda).
 *
 * KPIs são exibidos em cards no topo da toolbar (total aplicações,
 * área total, massa total, espessura média).
 */
export interface AplicacaoToolbarProps {
  filters: AplicacaoFilters;
  usinas: UsinaOption[];
  total: number;
  kpis: AplicacaoKpis;
}

export function AplicacaoToolbar({
  filters,
  usinas,
  total,
  kpis,
}: AplicacaoToolbarProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Helper: reconstrói searchParams aplicando mudanças pontuais.
  const pushFilters = (
    patch: Partial<Record<keyof AplicacaoFilters, string | null>>
  ) => {
    const params = new URLSearchParams(searchParams.toString());
    const map: Record<keyof AplicacaoFilters, string> = {
      dataInicio: "dataInicio",
      dataFim: "dataFim",
      usinaId: "usinaId",
      motivo: "motivo",
    };
    for (const key of Object.keys(patch) as (keyof AplicacaoFilters)[]) {
      const urlKey = map[key];
      const value = patch[key];
      if (value === null || value === undefined || value === "") {
        params.delete(urlKey);
      } else {
        params.set(urlKey, value);
      }
    }
    const qs = params.toString();
    router.push(qs ? `/aplicacoes?${qs}` : `/aplicacoes`);
  };

  const motivoOptions = useMemo(
    () =>
      MOTIVO_APLICACAO_FILTER_OPTIONS.map((o) => ({
        value: o.value,
        label: o.label,
      })),
    []
  );

  return (
    <div
      className="bg-paper border border-subtle rounded-md p-4 space-y-3"
      data-testid="aplicacao-toolbar"
    >
      {/* Linha 1: KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard label="Aplicações" value={String(total)} />
        <KpiCard
          label="Área total"
          value={rotuloAreaTotal(kpis)}
        />
        <KpiCard
          label="Massa total"
          value={formatMassa(kpis.massa_total_t)}
        />
        <KpiCard
          label="Espessura média"
          value={formatEspessura(kpis.espessura_media_mm)}
        />
      </div>

      {/* Linha 2: Filtros */}
      <div className="flex flex-wrap items-end gap-3 pt-3 border-t border-subtle">
        <DateRangePicker
          value={{ inicio: filters.dataInicio, fim: filters.dataFim }}
          onChange={(next) =>
            pushFilters({ dataInicio: next.inicio, dataFim: next.fim })
          }
          ariaLabel="Filtro por data de aplicação"
          startLabel="De"
          endLabel="Até"
        />

        <div className="flex flex-col gap-1">
          <label
            htmlFor="filtro-usina"
            className="text-label-sm uppercase tracking-[0.06em] font-semibold text-lichen"
          >
            Usina
          </label>
          <select
            id="filtro-usina"
            data-testid="filtro-usina"
            value={filters.usinaId ?? ""}
            onChange={(e) =>
              pushFilters({
                usinaId: e.target.value === "" ? null : e.target.value,
              })
            }
            className="bg-paper border border-input rounded-md px-2.5 py-1.5 text-app-body text-forest-ink focus:outline-hidden focus:ring-1 focus:ring-accent-500"
          >
            <option value="">Todas</option>
            {usinas.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nome}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-label-sm uppercase tracking-[0.06em] font-semibold text-lichen">
            Motivo
          </span>
          <SegmentedControl
            options={motivoOptions}
            value={(filters.motivo ?? "todos") as MotivoAplicacaoFilterValue}
            onChange={(v) =>
              pushFilters({
                motivo: v === "todos" ? null : (v as string),
              })
            }
            ariaLabel="Filtrar por motivo da aplicação"
          />
        </div>

        {(filters.dataInicio ||
          filters.dataFim ||
          filters.usinaId ||
          filters.motivo) && (
          <button
            type="button"
            onClick={() =>
              pushFilters({
                dataInicio: null,
                dataFim: null,
                usinaId: null,
                motivo: null,
              })
            }
            className="inline-flex items-center gap-1.5 whitespace-nowrap px-3 py-1.5 rounded-md text-app-label text-lichen hover:text-forest-ink hover:bg-parchment"
            data-testid="filtro-limpar"
          >
            <LimparFiltrosIcon width={16} height={16} />
            Limpar filtros
          </button>
        )}
      </div>
    </div>
  );
}
