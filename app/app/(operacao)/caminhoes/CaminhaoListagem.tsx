"use client";

import { useState } from "react";
import clsx from "clsx";
import { CaminhaoFormPanel } from "@/components/caminhao/CaminhaoFormPanel";
import { MotoristaCampo } from "@/components/caminhao/MotoristaCampo";
import { formatarPlaca } from "@/lib/domain/placa";
import { angulosFaltando, resumoFotos } from "@/lib/caminhao/status";
import type { CaminhaoListRow } from "@/lib/caminhao/schema";

/**
 * Listagem de caminhões do cliente (T-250 fatia 2). Cartões empilhados
 * (celular primeiro); selo "completo" ou "faltam N fotos". Quem pode
 * cadastrar completa as fotos que faltam na própria linha.
 */
export interface CaminhaoListagemProps {
  rows: CaminhaoListRow[];
  empreiteiras: { id: string; nome: string }[];
  podeCadastrar: boolean;
  /** DECISÃO-79 (LGPD): `podeVerMotorista`; a RLS já esconde o dado de quem não vê. */
  verMotorista?: boolean;
}

export function CaminhaoListagem({ rows, empreiteiras, podeCadastrar, verMotorista = false }: CaminhaoListagemProps) {
  const [aberto, setAberto] = useState<string | null>(null);

  if (rows.length === 0) {
    return (
      <p className="text-app-body text-lichen" data-testid="caminhoes-vazio">
        Nenhum caminhão cadastrado neste cliente.
      </p>
    );
  }

  return (
    <ul className="space-y-3" data-testid="caminhoes-lista">
      {rows.map((r) => {
        const fotos = resumoFotos(r.angulos);
        return (
          <li key={r.id} className="p-4 border border-subtle rounded-md bg-paper space-y-3" data-testid={`caminhao-${r.id}`}>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className="font-mono font-bold text-forest-ink text-xl">{formatarPlaca(r.placa)}</span>
              <span
                className={clsx(
                  "px-2.5 py-1 rounded-full text-app-label font-semibold",
                  fotos.completo ? "bg-status-ok-bg text-status-ok-text" : "bg-status-warn-bg text-status-warn-text"
                )}
              >
                {fotos.texto}
              </span>
            </div>
            <div className="text-app-body text-forest-ink">
              <span>{r.empreiteira_nome}</span>
              {!r.ativo && <span className="ml-2 text-app-label text-lichen">inativo</span>}
            </div>
            <div className="text-app-body text-lichen">
              {r.capacidade_t} t · {r.capacidade_m3} m³
            </div>
            {verMotorista && <MotoristaCampo caminhaoId={r.id} motorista={r.motorista} podeTrocar={podeCadastrar} />}
            {podeCadastrar && !fotos.completo && (
              <>
                <button
                  type="button"
                  onClick={() => setAberto(aberto === r.id ? null : r.id)}
                  className="px-4 min-h-[56px] rounded-md border border-subtle text-app-body font-semibold"
                >
                  Completar fotos
                </button>
                {aberto === r.id && (
                  <CaminhaoFormPanel
                    empreiteiras={empreiteiras}
                    caminhao={{ id: r.id, placa: formatarPlaca(r.placa), angulosFaltando: angulosFaltando(r.angulos) }}
                    onSaved={() => setAberto(null)}
                  />
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
