"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { KpiCard } from "@/components/ui/KpiCard";
import { calcularTaxaContaminacao, type PilhaSummary } from "@/lib/pilha/schema";
import type { UsinaOption } from "@/lib/usina/schema";
import { PilhaFormPanel } from "./PilhaFormPanel";
import { PilhaMapPanel } from "./PilhaMapPanel";
import { PilhaListagem } from "./PilhaListagem";

/**
 * PilhaWorkspace (T-19)
 *
 * Orquestrador client-side da tela /rap. Mantém:
 *   - `selectedId`: pilha atualmente selecionada (card no mapa ou na lista).
 *   - `pilhas`: estado local; sofre append quando uma nova pilha é criada
 *     via form (otimista) ou é repassado da prop quando o servidor refaz.
 *
 * Sync mapa↔lista: ambos consomem `selectedId` e chamam `setSelectedId`.
 * O efeito visual é:
 *   - Click no card → `onSelect` → state sobe → mapa faz `flyTo`.
 *   - Click no marker → `onSelect` → state sobe → card recebe borda brand.
 *
 * Event flow intencionalmente unidirecional por evento (sem loops):
 *   user action → onSelect(id) → setState → ambos componentes re-render.
 */
export interface PilhaWorkspaceProps {
  pilhasIniciais: PilhaSummary[];
  obraLabel: string;
  usinas: UsinaOption[];
}

export function PilhaWorkspace({
  pilhasIniciais,
  obraLabel,
  usinas,
}: PilhaWorkspaceProps) {
  const [pilhas, setPilhas] = useState<PilhaSummary[]>(pilhasIniciais);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const taxa = useMemo(() => calcularTaxaContaminacao(pilhas), [pilhas]);

  function handleCreated(_pilhaId: string) {
    // Otimismo: nova pilha aparece apenas após refresh do router (feito no
    // page.tsx via revalidatePath). Aqui apenas disparamos o evento para
    // futuras extensões (ex.: analytics, toast).
    // Estado local NÃO é modificado — o servidor é source of truth.
  }

  return (
    <div className="space-y-4" data-testid="pilha-workspace">
      <header className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-display text-app-h1 text-forest-ink">Pilhas de RAP</h1>
          <p className="text-app-body text-lichen mt-0.5">
            Obra ativa: <span className="font-semibold">{obraLabel}</span>
          </p>
        </div>
        <Link href="/rap/transferencias" className="text-app-body text-forest-ink hover:underline" data-testid="pilha-link-transferencias">
          Transferências de RAP
        </Link>
        {/* T-165 f2: gatilho do cadastro no canto superior direito. */}
        <PilhaFormPanel defaultOpen={false} onCreated={handleCreated} usinas={usinas} />
      </header>

      {/* T-106 — taxa de contaminação sobre as pilhas COM contaminação
          informada; o total medido vai junto pra taxa não esconder cobertura
          baixa (3 de 3 medidas ≠ 3 de 40 pilhas). */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4" data-testid="pilha-kpis">
        <KpiCard
          label="Pilhas cadastradas"
          value={pilhas.length}
        />
        <KpiCard
          label="Taxa de contaminação"
          value={taxa.percentual === null ? "—" : taxa.percentual.toLocaleString("pt-BR")}
          unidade={taxa.percentual === null ? undefined : "%"}
        />
        <KpiCard
          label="Pilhas contaminadas"
          value={`${taxa.contaminadas} de ${taxa.medidas} medidas`}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.5fr_1fr] gap-4">
        <PilhaMapPanel
          pilhas={pilhas}
          selectedId={selectedId}
          onSelect={setSelectedId}
        />
        <PilhaListagem
          pilhas={pilhas}
          selectedId={selectedId}
          onSelect={setSelectedId}
        />
      </div>
    </div>
  );
}
