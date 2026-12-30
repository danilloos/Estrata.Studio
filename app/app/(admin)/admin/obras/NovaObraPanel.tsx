"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { criarObraAction } from "@/lib/admin/obra/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { OBRA_STATUS, OBRA_STATUS_LABEL, type LoteOpcao, type ObraStatus } from "@/lib/admin/schema";
import { LoteSelect } from "./LoteSelect";
import { AvisoRascunho } from "@/components/rascunho/RascunhoUi";
import { CAMPOS_OBRA, sanearObra } from "@/lib/rascunho/formularios";
import { useRascunho } from "@/lib/rascunho/useRascunho";
import { NovoIcon } from "@/components/icons/acao";

export interface NovaObraPanelProps {
  projetos: { id: string; nome: string }[];
  /** T-166 — lotes do tenant; o seletor filtra pela concessão escolhida. */
  lotes: LoteOpcao[];
}

/** Cadastro de obra — Task usuário 2026-08-22 #2/#5, não existia CRUD antes. */
export function NovaObraPanel({ projetos, lotes }: NovaObraPanelProps) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [codigo, setCodigo] = useState("");
  const [contrato, setContrato] = useState("");
  const [projetoId, setProjetoId] = useState(projetos[0]?.id ?? "");
  const [status, setStatus] = useState<ObraStatus>("ativo");
  const [loteId, setLoteId] = useState("");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  // Rascunho automático (só no aparelho): chave por usuário + cliente; envio com sucesso apaga.
  const rascunho = useRascunho({
    form: "obra", alvo: null, ativo: aberto, valores: { nome, codigo, contrato, projeto_id: projetoId, status, lote_concessao_id: loteId }, campos: CAMPOS_OBRA,
  });
  function continuarRascunho() {
    const g = rascunho.continuar();
    if (!g) return;
    const v = sanearObra(g, { projetos: projetos.map((p) => p.id), lotes: lotes.map((l) => l.id) });
    if (typeof v.nome === "string") setNome(v.nome);
    if (typeof v.codigo === "string") setCodigo(v.codigo);
    if (typeof v.contrato === "string") setContrato(v.contrato);
    if (typeof v.projeto_id === "string") setProjetoId(v.projeto_id);
    if (typeof v.status === "string") setStatus(v.status as ObraStatus);
    if (typeof v.lote_concessao_id === "string") setLoteId(v.lote_concessao_id);
  }

  const fieldError = (field: string) =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarObraAction({
          nome,
          codigo,
          projeto_id: projetoId,
          status,
          lote_concessao_id: loteId,
          ...(contrato.trim() ? { contrato } : {}),
        });
        setState(result);
        if (result.ok) {
          rascunho.apagar();
          setNome("");
          setCodigo("");
          setContrato("");
          setStatus("ativo");
          setLoteId("");
          setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  }

  return (
    <FormPanel
      title="Nova obra"
      ctaLabel="+ Nova obra"
      open={aberto}
      onOpenChange={setAberto}
    >
    {projetos.length === 0 ? (
      // Antes o botão ficava desabilitado; a pílula do FormPanel não
      // desabilita, então a orientação vai para dentro do painel.
      <p className="text-app-body text-lichen">
        Cadastre uma concessão em Projetos antes de criar obras.
      </p>
    ) : (
    <form onSubmit={onSubmit} className="space-y-4">
      {rascunho.aviso && <AvisoRascunho salvoEm={rascunho.aviso.salvoEm} aoContinuar={continuarRascunho} aoDescartar={rascunho.descartarAviso} />}
      <label className="block">
        <span className="text-app-label font-medium text-lichen">Nome</span>
        <input
          value={nome}
          onChange={(e) => setNome(e.target.value)}
          required
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
        {fieldError("nome") && <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Código</span>
        <input
          value={codigo}
          onChange={(e) => setCodigo(e.target.value)}
          placeholder="código interno da obra"
          className="mt-1 w-full px-3 py-2 rounded-input border border-data font-mono text-app-cell"
        />
        {fieldError("codigo") && <p className="text-app-label text-status-block-text mt-1">{fieldError("codigo")}</p>}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Contrato (opcional)</span>
        <input
          value={contrato}
          onChange={(e) => setContrato(e.target.value)}
          maxLength={120}
          placeholder="número ou referência do contrato da obra"
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        />
        {fieldError("contrato") && <p className="text-app-label text-status-block-text mt-1">{fieldError("contrato")}</p>}
      </label>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Concessão</span>
        <select
          value={projetoId}
          onChange={(e) => {
            setProjetoId(e.target.value);
            // Lote é da concessão: trocou a concessão, o lote antigo não vale mais.
            setLoteId("");
          }}
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        >
          {projetos.map((p) => (
            <option key={p.id} value={p.id}>{p.nome}</option>
          ))}
        </select>
        {fieldError("projeto_id") && <p className="text-app-label text-status-block-text mt-1">{fieldError("projeto_id")}</p>}
      </label>

      <LoteSelect
        lotes={lotes}
        projetoId={projetoId}
        value={loteId}
        onChange={setLoteId}
        error={fieldError("lote_concessao_id")}
        className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
      />

      <label className="block">
        <span className="text-app-label font-medium text-lichen">Status</span>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as ObraStatus)}
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body"
        >
          {OBRA_STATUS.map((s) => (
            <option key={s} value={s}>{OBRA_STATUS_LABEL[s]}</option>
          ))}
        </select>
      </label>

      {state && !state.ok && <p className="text-app-label text-status-block-text">{state.error}</p>}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
          <NovoIcon width={20} height={20} />
          {pending ? "Criando…" : "Criar obra"}
        </button>
        <button type="button" onClick={() => setAberto(false)} className="btn btn-outline btn-sm">
          Cancelar
        </button>
      </div>
    </form>
    )}
    </FormPanel>
  );
}
