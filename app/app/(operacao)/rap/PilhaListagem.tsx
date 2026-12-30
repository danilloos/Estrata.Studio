"use client";

import Link from "next/link";
import clsx from "clsx";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  PILHA_STATUS_TO_BADGE,
  PILHA_STATUS_LABEL,
  type PilhaSummary,
} from "@/lib/pilha/schema";

/**
 * PilhaListagem (T-19 + T-20)
 *
 * Lista de cards de pilhas de RAP. Cada card mostra:
 *   - Nome da pilha (h4) — Link para `/rap/[id]` (detalhe T-20)
 *   - StatusBadge (Disponível / Atenção)
 *   - Rodovia + KM (quando presentes)
 *   - Volume (m³) + Massa (t) quando disponíveis
 *
 * Interações:
 *   - Click no **nome** navega para `/rap/{id}` (T-20 detalhe). Link usa
 *     `stopPropagation` para não disparar `onSelect` ao mesmo tempo.
 *   - Click em outra área do card, `onMouseEnter` e `onFocus` chamam
 *     `onSelect(id)` para sincronizar com o mapa (highlight + flyTo).
 *   - Card selecionado (`selectedId`) recebe borda verde `border-forest-ink`.
 *
 * Observação HTML: card é `<div role="button">` (não `<button>`) para permitir
 * `<a>` aninhado no nome (regra HTML: button não pode conter interactive).
 * A11y preservada via `role + tabIndex + onKeyDown(Enter/Space)`.
 */
export interface PilhaListagemProps {
  pilhas: PilhaSummary[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
}

export function PilhaListagem({
  pilhas,
  selectedId,
  onSelect,
}: PilhaListagemProps) {
  if (pilhas.length === 0) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full text-center px-4 py-8"
        data-testid="pilha-listagem-empty"
      >
        <div className="text-lichen text-app-body">
          Nenhuma pilha cadastrada.
        </div>
        <div className="text-app-label text-lichen mt-1">
          Abra &ldquo;Cadastrar nova pilha&rdquo; para cadastrar a primeira.
        </div>
      </div>
    );
  }

  return (
    <ul
      className="flex flex-col gap-2 overflow-y-auto max-h-[460px] pr-1"
      data-testid="pilha-listagem"
    >
      {pilhas.map((pilha) => (
        <li key={pilha.id}>
          <div
            role="button"
            tabIndex={0}
            onClick={() => onSelect?.(pilha.id)}
            onMouseEnter={() => onSelect?.(pilha.id)}
            onFocus={() => onSelect?.(pilha.id)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect?.(pilha.id);
              }
            }}
            className={clsx(
              "w-full text-left cursor-pointer",
              "bg-paper border rounded-md",
              "px-3 py-2.5",
              "transition-colors",
              "hover:border-accent-500 hover:bg-parchment",
              "focus:outline-hidden focus:ring-2 focus:ring-accent-500",
              selectedId === pilha.id
                ? "border-forest-ink ring-1 ring-forest-ink"
                : "border-subtle"
            )}
            data-testid={`pilha-card-${pilha.id}`}
            data-selected={selectedId === pilha.id ? "true" : undefined}
            aria-pressed={selectedId === pilha.id}
          >
            <div className="flex items-start justify-between gap-2 mb-1">
              <Link
                href={`/rap/${pilha.id}`}
                onClick={(e) => e.stopPropagation()}
                onFocus={() => onSelect?.(pilha.id)}
                onMouseEnter={() => onSelect?.(pilha.id)}
                className="text-app-body font-bold text-forest-ink leading-tight line-clamp-2 hover:text-forest-ink transition-colors"
                data-testid={`pilha-card-link-${pilha.id}`}
              >
                {pilha.nome}
              </Link>
              <StatusBadge
                status={PILHA_STATUS_TO_BADGE[pilha.status]}
                label={PILHA_STATUS_LABEL[pilha.status]}
              />
            </div>

            {(pilha.rodovia || pilha.km) && (
              <div className="text-app-label text-lichen mb-0.5">
                {[pilha.rodovia, pilha.km].filter(Boolean).join(" · ")}
              </div>
            )}

            {pilha.municipio && (
              <div className="text-app-label text-lichen mb-0.5">
                {pilha.municipio}
              </div>
            )}

            {pilha.usina_nome && (
              <div className="text-app-label text-lichen mb-0.5">
                Baia da usina: <span className="text-forest-ink font-semibold">{pilha.usina_nome}</span>
              </div>
            )}

            {(pilha.volume_m3 !== null || pilha.massa_t !== null) && (
              <div className="flex items-center gap-3 mt-1.5 text-app-label">
                {pilha.volume_m3 !== null && (
                  <span className="text-forest-ink">
                    <span className="text-lichen">Vol:</span>{" "}
                    {formatNumber(pilha.volume_m3)} m³
                  </span>
                )}
                {pilha.massa_t !== null && (
                  <span className="text-forest-ink">
                    <span className="text-lichen">Massa:</span>{" "}
                    {formatNumber(pilha.massa_t)} t
                  </span>
                )}
              </div>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Formata número com 1 casa decimal (se > 10) ou inteiro. */
function formatNumber(n: number): string {
  if (Math.abs(n) >= 100) return Math.round(n).toString();
  return n.toFixed(1);
}
