"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import {
  MATRIZ_EVIDENCIAS,
  resolverObrigatoriedade,
  STATUS_EVIDENCIA_LABEL,
  type ContextoAplicabilidade,
  type GrupoEvidencia,
  type ItemMatriz,
  type JazidaItemKey,
  type StatusEvidencia,
} from "@/lib/domain/jazida_catalogo";
import { STATUS_EVIDENCIA_FORM, type JazidaEvidenciaRow } from "@/lib/jazida_ciclo/schema";
import { salvarEvidenciaAction, type EvidenciaActionState } from "./ciclo_actions";
import { SalvarIcon } from "@/components/icons/acao";

/**
 * MatrizEvidenciasPanel (T-122b) — os 31 itens do catálogo T-119
 * (`lib/domain/jazida_catalogo/matriz.ts`), 1 linha editável por item,
 * agrupada pela taxonomia `GrupoEvidencia` (mesma do Estrata v103).
 *
 * `resolverObrigatoriedade` decide o que aparece: itens `NAO_APLICAVEL` no
 * contexto da jazida (origem incompatível) são **omitidos**, não mostrados
 * desabilitados — 31 controles já é denso, um item que nunca poderia se
 * aplicar só adiciona ruído.
 *
 * `contexto.usosPretendidos` fica `undefined` de propósito: `uso_previsto`
 * na jazida é texto livre (300 chars), não a enum `UsoPretendido` que a
 * matriz espera — sem parser confiável, os itens por uso caem no default
 * seguro de `resolverObrigatoriedade` (RECOMENDADO, não NAO_APLICAVEL).
 */
export interface MatrizEvidenciasPanelProps {
  jazidaId: string;
  evidencias: JazidaEvidenciaRow[];
  contexto: ContextoAplicabilidade;
  /** T-127: ensaios FE02/FE20 vinculados a pontos/amostras desta jazida,
   * agregados por item da matriz (`derivarPonte`) — vira badge "N ensaios →
   * sugere OK"; o humano ainda decide o status. */
  contagensEnsaios?: ReadonlyMap<JazidaItemKey, number>;
}

const GRUPO_LABEL: Readonly<Record<GrupoEvidencia, string>> = Object.freeze({
  identificacao: "Identificação",
  documentacao: "Documentação",
  sondagem: "Sondagem",
  geotecnia: "Geotecnia",
  pavimentacao: "Pavimentação",
  volume: "Volume",
  restricoes: "Restrições",
});

const OBRIGATORIEDADE_LABEL: Readonly<Record<string, string>> = Object.freeze({
  OBRIGATORIO: "Obrigatório",
  RECOMENDADO: "Recomendado",
  OPCIONAL: "Opcional",
});

export function MatrizEvidenciasPanel({
  jazidaId,
  evidencias,
  contexto,
  contagensEnsaios,
}: MatrizEvidenciasPanelProps) {
  const statusPorItem = new Map(evidencias.map((e) => [e.item_key, e]));

  const itensPorGrupo = new Map<GrupoEvidencia, ItemMatriz[]>();
  for (const item of MATRIZ_EVIDENCIAS) {
    if (resolverObrigatoriedade(item, contexto) === "NAO_APLICAVEL") continue;
    const lista = itensPorGrupo.get(item.grupo) ?? [];
    lista.push(item);
    itensPorGrupo.set(item.grupo, lista);
  }

  return (
    <section
      className="space-y-4"
      aria-label="Matriz de evidências"
      data-testid="matriz-evidencias-panel"
    >
      <h2 className="font-display text-app-card text-forest-ink">Matriz de evidências</h2>
      {Array.from(itensPorGrupo.entries()).map(([grupo, itens]) => (
        <div key={grupo} className="rounded-card bg-paper elev-lattice p-4">
          <h3 className="font-sans font-semibold text-forest-ink text-app-body mb-2.5">
            {GRUPO_LABEL[grupo]}
          </h3>
          <ul className="divide-y divide-subtle list-none p-0 m-0">
            {itens.map((item) => (
              <li key={item.item_key} className="py-2.5">
                <EvidenciaLinha
                  jazidaId={jazidaId}
                  item={item}
                  obrigatoriedade={resolverObrigatoriedade(item, contexto)}
                  row={statusPorItem.get(item.item_key) ?? null}
                  nEnsaios={contagensEnsaios?.get(item.item_key) ?? 0}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

function EvidenciaLinha({
  jazidaId,
  item,
  obrigatoriedade,
  row,
  nEnsaios,
}: {
  jazidaId: string;
  item: ItemMatriz;
  obrigatoriedade: string;
  row: JazidaEvidenciaRow | null;
  nEnsaios: number;
}) {
  const router = useRouter();
  const podeEscrever = usePodeEscrever();
  const [status, setStatus] = useState<StatusEvidencia>(row?.status ?? "nao_avaliado");
  const [rastreabilidade, setRastreabilidade] = useState(row?.rastreabilidade ?? "");
  const [pending, setPending] = useState(false);
  const [state, setState] = useState<EvidenciaActionState | null>(null);

  function onSalvar() {
    setPending(true);
    void (async () => {
      try {
        const result = await salvarEvidenciaAction({
          jazida_id: jazidaId,
          item_key: item.item_key,
          status,
          rastreabilidade,
          observacao: row?.observacao ?? null,
        });
        setState(result);
        if (result.ok) router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2 items-start">
      <div className="min-w-0">
        <p className="text-app-body text-forest-ink">
          {item.label}
          {obrigatoriedade !== "OBRIGATORIO" && (
            <span className="text-app-label text-lichen ml-1.5">
              ({OBRIGATORIEDADE_LABEL[obrigatoriedade] ?? obrigatoriedade})
            </span>
          )}
        </p>
        <p className="text-app-label text-lichen">{item.fonteEsperada}</p>
        {nEnsaios > 0 && (
          <p
            className="text-caption text-accent-700"
            data-testid={`evidencia-ensaio-${item.item_key}`}
          >
            {nEnsaios} ensaio{nEnsaios > 1 ? "s" : ""} → sugere OK
          </p>
        )}
      </div>
      {!podeEscrever ? (
        <p className="text-app-label text-forest-ink" data-testid={`evidencia-leitura-${item.item_key}`}>
          {STATUS_EVIDENCIA_LABEL[status]}
          {rastreabilidade ? ` · ${rastreabilidade}` : ""}
        </p>
      ) : (
      <div className="flex items-center gap-2">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as StatusEvidencia)}
          disabled={pending}
          data-testid={`evidencia-status-${item.item_key}`}
          className="border border-data rounded-input px-2 py-1.5 text-app-label text-forest-ink"
        >
          {STATUS_EVIDENCIA_FORM.map((s) => (
            <option key={s} value={s}>
              {STATUS_EVIDENCIA_LABEL[s]}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={rastreabilidade ?? ""}
          onChange={(e) => setRastreabilidade(e.target.value)}
          disabled={pending}
          placeholder="Rastreabilidade"
          className="border border-data rounded-input px-2 py-1.5 text-app-label text-forest-ink w-40"
        />
        <button
          type="button"
          onClick={onSalvar}
          disabled={pending}
          data-testid={`evidencia-salvar-${item.item_key}`}
          className="inline-flex items-center gap-1.5 whitespace-nowrap text-caption text-accent-700 underline disabled:opacity-60"
        >
          <SalvarIcon width={16} height={16} />
          {pending ? "…" : "Salvar"}
        </button>
      </div>
      )}
      {state && !state.ok && (
        <p role="alert" className="text-app-label text-status-block-dot sm:col-span-2">
          {state.error}
        </p>
      )}
    </div>
  );
}
