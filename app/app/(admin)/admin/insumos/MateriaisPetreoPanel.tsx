"use client";

import { useState } from "react";
import { ExcluirIcon, NovoIcon, SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { DataTable, type DataTableColumn } from "@/components/ui/DataTable";
import { InfoPopover } from "@/components/ui/InfoPopover";
import { salvarMaterialPetreoAction, excluirMaterialPetreoAction } from "@/lib/insumo/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import {
  MATERIAL_PETREO_CATEGORIAS,
  MATERIAL_PETREO_CATEGORIA_LABEL,
  type MaterialPetreoRow,
  type MaterialPetreoCategoria,
} from "@/lib/insumo/schema";
import { inputClsData } from "@/components/ui/inputCls";

const labelCls = "text-app-label font-medium text-lichen";

export function MateriaisPetreoPanel({ rows }: { rows: MaterialPetreoRow[] }) {
  const router = useRouter();
  const [editando, setEditando] = useState<MaterialPetreoRow | "novo" | null>(null);

  const columns: DataTableColumn<MaterialPetreoRow>[] = [
    { key: "codigo", header: "Código", accessor: (r) => r.codigo, width: "160px" },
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
      accessor: (r) => MATERIAL_PETREO_CATEGORIA_LABEL[r.categoria],
    },
    {
      key: "densidades",
      header: "Densidade (t/m³) solta · comp. · real",
      align: "right",
      render: (r) => (
        <span className="font-mono text-app-cell tnum">
          {fmt(r.densidade_solta_t_m3)} · {fmt(r.densidade_compactada_t_m3)} · {fmt(r.densidade_real_t_m3)}
        </span>
      ),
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
    <div className="space-y-3" data-testid="petreos-catalogo-panel">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="font-sans font-bold text-forest-ink text-base">
          Materiais pétreos{" "}
          <span className="text-lichen font-semibold text-body-sm ml-1">({rows.length} registros)</span>
        </h2>
        <button type="button" onClick={() => setEditando("novo")} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <NovoIcon width={20} height={20} />
          Novo material
        </button>
      </div>

      {editando && (
        <MaterialPetreoFormPanel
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
        emptyMessage="Nenhum material pétreo cadastrado."
        testId="petreos-catalogo-table"
      />
    </div>
  );
}

function MaterialPetreoFormPanel({
  registro,
  onFechar,
  onSalvo,
}: {
  registro: MaterialPetreoRow | null;
  onFechar: () => void;
  onSalvo: () => void;
}) {
  const [codigo, setCodigo] = useState(registro?.codigo ?? "");
  const [nome, setNome] = useState(registro?.nome ?? "");
  const [categoria, setCategoria] = useState<MaterialPetreoCategoria>(
    registro?.categoria ?? "petreo"
  );
  const [solta, setSolta] = useState(registro?.densidade_solta_t_m3?.toString() ?? "");
  const [compactada, setCompactada] = useState(registro?.densidade_compactada_t_m3?.toString() ?? "");
  const [real, setReal] = useState(registro?.densidade_real_t_m3?.toString() ?? "");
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
        const result = await salvarMaterialPetreoAction({
          id: registro?.id,
          codigo,
          nome,
          categoria,
          densidade_solta_t_m3: solta ? Number(solta) : undefined,
          densidade_compactada_t_m3: compactada ? Number(compactada) : undefined,
          densidade_real_t_m3: real ? Number(real) : undefined,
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
        const result = await excluirMaterialPetreoAction(registro.id);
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
      data-testid="petreo-form-panel"
    >
      <div className="flex items-center gap-2.5">
        <span className="pill-category">{registro ? "Editar" : "Cadastro"}</span>
        <span className="font-display text-app-card text-forest-ink">
          {registro ? registro.nome : "Novo material pétreo"}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label className="block">
          <span className={labelCls}>Código *</span>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} required className={clsx(inputClsData, "font-mono")} data-testid="petreo-form-codigo" />
          {fieldError("codigo") && <p className="text-app-label text-status-block-text mt-1">{fieldError("codigo")}</p>}
        </label>

        <label className="block">
          <span className={labelCls}>Categoria *</span>
          <select value={categoria} onChange={(e) => setCategoria(e.target.value as MaterialPetreoCategoria)} className={inputClsData} data-testid="petreo-form-categoria">
            {MATERIAL_PETREO_CATEGORIAS.map((c) => (
              <option key={c} value={c}>{MATERIAL_PETREO_CATEGORIA_LABEL[c]}</option>
            ))}
          </select>
        </label>
      </div>

      <label className="block">
        <span className={labelCls}>Nome canônico *</span>
        <input value={nome} onChange={(e) => setNome(e.target.value)} required className={inputClsData} data-testid="petreo-form-nome" />
        {fieldError("nome") && <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>}
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <label className="block">
          <span className={labelCls}>Densidade solta (t/m³)</span>
          <input value={solta} onChange={(e) => setSolta(e.target.value)} inputMode="decimal" className={clsx(inputClsData, "font-mono text-app-cell")} />
        </label>
        <label className="block">
          <span className={labelCls}>Densidade compactada (t/m³)</span>
          <input value={compactada} onChange={(e) => setCompactada(e.target.value)} inputMode="decimal" className={clsx(inputClsData, "font-mono text-app-cell")} />
        </label>
        <label className="block">
          <span className={labelCls}>Densidade real (t/m³)</span>
          <input value={real} onChange={(e) => setReal(e.target.value)} inputMode="decimal" className={clsx(inputClsData, "font-mono text-app-cell")} />
        </label>
      </div>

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

function fmt(v: number | null): string {
  return v === null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}
