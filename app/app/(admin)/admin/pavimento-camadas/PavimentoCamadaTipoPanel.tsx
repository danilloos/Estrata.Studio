"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EditarIcon, SalvarIcon } from "@/components/icons/acao";
import {
  criarCamadaTipoAction,
  atualizarCamadaTipoAction,
  type CamadaTipoActionState,
} from "@/lib/pavimento/catalogo_actions";
import {
  PAVIMENTO_CAMADA_GRUPOS,
  PAVIMENTO_CAMADA_GRUPO_LABEL,
  type PavimentoCamadaGrupo,
  type PavimentoCamadaTipoRow,
} from "@/lib/pavimento/schema";

/**
 * T-68 — painel admin do catálogo de tipo de camada. Espelha
 * PlanoControlePanel (form de criação + lista com ações inline).
 * Sem exclusão — `pavimento_camada.tipo_id` é `on delete restrict`; tipos
 * em uso só podem ser desativados, nunca removidos.
 */
export function PavimentoCamadaTipoPanel({ rows }: { rows: PavimentoCamadaTipoRow[] }) {
  const router = useRouter();
  const [grupo, setGrupo] = useState<PavimentoCamadaGrupo>("estrutura_pavimento");
  const [nome, setNome] = useState("");
  const [ordem, setOrdem] = useState("0");
  const [state, setState] = useState<CamadaTipoActionState | null>(null);
  const [pending, setPending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarCamadaTipoAction({ grupo, nome, ordem, ativo: true });
        setState(result);
        if (result.ok) {
          setNome("");
          setOrdem("0");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  function onToggleAtivo(row: PavimentoCamadaTipoRow) {
    void (async () => {
      const result = await atualizarCamadaTipoAction(row.id, {
        grupo: row.grupo,
        nome: row.nome,
        ordem: row.ordem,
        ativo: !row.ativo,
      });
      setState(result);
      if (result.ok) router.refresh();
    })();
  }

  return (
    <div className="grid gap-5 md:grid-cols-2 items-start">
      <form onSubmit={onSubmit} className="rounded-card bg-paper p-5 elev-lattice space-y-4">
        <div className="flex items-center gap-2.5">
          <span className="pill-category">Camadas</span>
          <span className="font-display text-app-card text-forest-ink">Novo tipo</span>
        </div>

        <label className="block">
          <span className="text-app-label text-lichen">Grupo</span>
          <select
            value={grupo}
            onChange={(e) => setGrupo(e.target.value as PavimentoCamadaGrupo)}
            className="mt-1 w-full px-2.5 py-1.5 rounded-input border border-data text-app-cell"
          >
            {PAVIMENTO_CAMADA_GRUPOS.map((g) => (
              <option key={g} value={g}>{PAVIMENTO_CAMADA_GRUPO_LABEL[g]}</option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Nome</span>
          <input
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Reforço de sub-leito"
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
        </label>

        <label className="block">
          <span className="text-app-label font-medium text-lichen">Ordem</span>
          <input
            type="number"
            min={0}
            value={ordem}
            onChange={(e) => setOrdem(e.target.value)}
            className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
          />
        </label>

        {state && !state.ok && (
          <p className="text-app-label text-status-block-text">{state.error}</p>
        )}

        <button type="submit" disabled={pending} className="btn btn-fill btn-sm">
          {pending ? "Salvando…" : "Adicionar tipo"}
        </button>
      </form>

      <div className="rounded-card bg-paper p-5 elev-lattice">
        <div className="flex items-center gap-2.5 mb-4">
          <span className="pill-category">Catálogo</span>
          <span className="font-display text-app-card text-forest-ink">Tipos cadastrados</span>
        </div>

        {PAVIMENTO_CAMADA_GRUPOS.map((g) => {
          const tipos = rows.filter((r) => r.grupo === g);
          if (tipos.length === 0) return null;
          return (
            <div key={g} className="mb-4 last:mb-0">
              <p className="text-app-eyebrow uppercase text-lichen mb-1.5">
                {PAVIMENTO_CAMADA_GRUPO_LABEL[g]}
              </p>
              <div className="flex flex-col gap-2">
                {tipos.map((row) => (
                  <PavimentoCamadaTipoRowItem
                    key={row.id}
                    row={row}
                    isEditing={editingId === row.id}
                    onEdit={() => setEditingId(row.id)}
                    onCancelEdit={() => setEditingId(null)}
                    onSaved={() => {
                      setEditingId(null);
                      router.refresh();
                    }}
                    onToggleAtivo={() => onToggleAtivo(row)}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function PavimentoCamadaTipoRowItem({
  row,
  isEditing,
  onEdit,
  onCancelEdit,
  onSaved,
  onToggleAtivo,
}: {
  row: PavimentoCamadaTipoRow;
  isEditing: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSaved: () => void;
  onToggleAtivo: () => void;
}) {
  const [nome, setNome] = useState(row.nome);
  const [ordem, setOrdem] = useState(String(row.ordem));
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | undefined>();

  function onSalvar() {
    setPending(true);
    void (async () => {
      try {
        const result = await atualizarCamadaTipoAction(row.id, {
          grupo: row.grupo,
          nome,
          ordem,
          ativo: row.ativo,
        });
        if (!result.ok) {
          setError(result.error);
          return;
        }
        onSaved();
      } finally {
        setPending(false);
      }
    })();
  }

  if (isEditing) {
    return (
      <div className="flex items-center gap-2 rounded-sm data-border px-3 py-2" data-testid={`pav-camada-tipo-edit-${row.id}`}>
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          className="flex-1 px-2 py-1 rounded-input border border-data text-app-body"
        />
        <input
          type="number"
          min={0}
          value={ordem}
          onChange={(e) => setOrdem(e.target.value)}
          className="w-16 px-2 py-1 rounded-input border border-data text-app-body"
        />
        {error && <span className="text-app-label text-status-block-text">{error}</span>}
        <button type="button" onClick={onSalvar} disabled={pending} className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label text-forest-ink font-medium">
          <SalvarIcon width={16} height={16} />
          {pending ? "Salvando…" : "Salvar"}
        </button>
        <button type="button" onClick={onCancelEdit} className="text-app-label text-lichen">
          Cancelar
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 rounded-sm data-border px-3 py-2" data-testid={`pav-camada-tipo-${row.id}`}>
      <span className="flex-1 text-app-body text-forest-ink">
        {row.nome}
        {!row.ativo && <span className="ml-2 text-app-label text-lichen">(inativo)</span>}
      </span>
      <button type="button" onClick={onEdit} className="inline-flex items-center gap-1.5 whitespace-nowrap text-app-label text-forest-ink">
        <EditarIcon width={16} height={16} />
        Editar
      </button>
      <button type="button" onClick={onToggleAtivo} className="text-app-label text-status-block-text">
        {row.ativo ? "Desativar" : "Ativar"}
      </button>
    </div>
  );
}
