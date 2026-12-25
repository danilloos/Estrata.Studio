"use client";

import { useState } from "react";
import { ExcluirIcon, NovoIcon, SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { InfoPopover } from "@/components/ui/InfoPopover";
import { salvarLiganteAction, excluirLiganteAction } from "@/lib/insumo/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import {
  LIGANTE_CATEGORIAS,
  LIGANTE_CATEGORIA_LABEL,
  type LiganteCatalogoRow,
  type LiganteCategoria,
} from "@/lib/insumo/schema";
import { inputClsData } from "@/components/ui/inputCls";

const labelCls = "text-app-label font-medium text-lichen";

export function LigantesCatalogoPanel({ rows }: { rows: LiganteCatalogoRow[] }) {
  const router = useRouter();
  const [editando, setEditando] = useState<LiganteCatalogoRow | "novo" | null>(null);

  const columns: DataTableColumn<LiganteCatalogoRow>[] = [
    { key: "codigo", header: "Código", accessor: (r) => r.codigo, width: "140px" },
    {
      key: "nome",
      header: "Nome",
      render: (r) => (
        <span className="inline-flex items-center gap-1.5">
          {r.nome}
          <InfoPopover
            titulo={r.nome}
            descricao={r.descricao_padrao}
            norma={r.norma_referencia}
            url={r.url_referencia}
          />
        </span>
      ),
    },
    {
      key: "categoria",
      header: "Categoria",
      accessor: (r) => LIGANTE_CATEGORIA_LABEL[r.categoria],
    },
    {
      key: "ativo",
      header: "Status",
      width: "100px",
      render: (r) => (
        <span className={clsx("text-app-label font-semibold", r.ativo ? "text-status-ok-text" : "text-lichen")}>
          {r.ativo ? "Ativo" : "Inativo"}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-3" data-testid="ligantes-catalogo-panel">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-sans font-bold text-forest-ink text-base">
          Ligantes e emulsões{" "}
          <span className="text-lichen font-semibold text-body-sm ml-1">({rows.length} registros)</span>
        </h2>
        <button type="button" onClick={() => setEditando("novo")} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <NovoIcon width={20} height={20} />
          Novo ligante
        </button>
      </div>

      {editando && (
        <LiganteFormPanel
          registro={editando === "novo" ? null : editando}
          onFechar={() => setEditando(null)}
          onSalvo={() => {
            setEditando(null);
            router.refresh();
          }}
        />
      )}

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        onRowClick={(r) => setEditando(r)}
        emptyMessage="Nenhum ligante cadastrado."
        testId="ligantes-catalogo-table"
      />
    </div>
  );
}

function LiganteFormPanel({
  registro,
  onFechar,
  onSalvo,
}: {
  registro: LiganteCatalogoRow | null;
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [codigo, setCodigo] = useState(registro?.codigo ?? "");
  const [nome, setNome] = useState(registro?.nome ?? "");
  const [categoria, setCategoria] = useState<LiganteCategoria>(
    registro?.categoria ?? "cap_convencional"
  );
  const [nomeAnpOficial, setNomeAnpOficial] = useState(registro?.nome_anp_oficial ?? "");
  const [descricao, setDescricao] = useState(registro?.descricao_padrao ?? "");
  const [norma, setNorma] = useState(registro?.norma_referencia ?? "");
  const [url, setUrl] = useState(registro?.url_referencia ?? "");
  const [ativo, setAtivo] = useState(registro?.ativo ?? true);
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await salvarLiganteAction({
          id: registro?.id,
          codigo,
          nome,
          categoria,
          nome_anp_oficial: nomeAnpOficial,
          descricao_padrao: descricao,
          norma_referencia: norma,
          url_referencia: url,
          ativo,
        });
        setState(result);
        if (result.ok) onSalvo();
      } finally {
        setPending(false);
      }
    })();
  }

  function onExcluir() {
    if (!registro) return;
    setPending(true);
    void (async () => {
      try {
        const result = await excluirLiganteAction(registro.id);
        setState(result);
        if (result.ok) onSalvo();
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <form
      onSubmit={onSubmit}
      className="rounded-card bg-paper p-5 elev-lattice space-y-4 max-w-2xl"
      data-testid="ligante-form-panel"
    >
      <div className="flex items-center gap-2.5">
        <span className="pill-category">{registro ? "Editar" : "Cadastro"}</span>
        <span className="font-display text-app-card text-forest-ink">
          {registro ? registro.nome : "Novo ligante"}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block">
          <span className={labelCls}>Código *</span>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} required className={clsx(inputClsData, "font-mono")} data-testid="ligante-form-codigo" />
          {fieldError("codigo") && <p className="text-app-label text-status-block-text mt-1">{fieldError("codigo")}</p>}
        </label>

        <label className="block">
          <span className={labelCls}>Categoria *</span>
          <select value={categoria} onChange={(e) => setCategoria(e.target.value as LiganteCategoria)} className={inputClsData} data-testid="ligante-form-categoria">
            {LIGANTE_CATEGORIAS.map((c) => (
              <option key={c} value={c}>{LIGANTE_CATEGORIA_LABEL[c]}</option>
            ))}
          </select>
        </label>
      </div>

      <label className="block">
        <span className={labelCls}>Nome canônico *</span>
        <input value={nome} onChange={(e) => setNome(e.target.value)} required className={inputClsData} data-testid="ligante-form-nome" />
        {fieldError("nome") && <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>}
      </label>

      <label className="block">
        <span className={labelCls}>Nome oficial ANP (série de preços, se houver)</span>
        <input value={nomeAnpOficial} onChange={(e) => setNomeAnpOficial(e.target.value)} className={clsx(inputClsData, "font-mono text-app-cell")} />
      </label>

      <label className="block">
        <span className={labelCls}>Descrição (tooltip)</span>
        <textarea value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={2} className={inputClsData} />
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block">
          <span className={labelCls}>Norma de referência</span>
          <input value={norma} onChange={(e) => setNorma(e.target.value)} className={inputClsData} />
        </label>
        <label className="block">
          <span className={labelCls}>URL de consulta</span>
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" className={inputClsData} />
          {fieldError("url_referencia") && <p className="text-app-label text-status-block-text mt-1">{fieldError("url_referencia")}</p>}
        </label>
      </div>

      <label className="flex items-center gap-2">
        <input type="checkbox" checked={ativo} onChange={(e) => setAtivo(e.target.checked)} />
        <span className={labelCls}>Ativo</span>
      </label>

      {state && !state.ok && <p className="text-app-label text-status-block-text">{state.error}</p>}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : "Salvar"}
        </button>
        <button type="button" onClick={onFechar} className="btn btn-outline btn-sm">
          Cancelar
        </button>
        {registro && (
          <button type="button" onClick={onExcluir} disabled={pending} className="btn btn-outline btn-sm ml-auto inline-flex items-center gap-2 whitespace-nowrap text-status-block-text border-status-block-dot/40">
            <ExcluirIcon width={20} height={20} />
            Excluir
          </button>
        )}
      </div>
    </form>
  );
}
