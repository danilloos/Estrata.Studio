"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { criarLoteConcessaoAction } from "@/lib/admin/lote/actions";
import type { AdminActionState } from "@/lib/admin/_shared";
import { inputClsData } from "@/components/ui/inputCls";
import { NovoIcon } from "@/components/icons/acao";

const labelCls = "text-app-label font-medium text-lichen";
const errorCls = "text-app-label text-status-block-text mt-1";

export interface NovoLotePanelProps {
  projetos: { id: string; nome: string }[];
}

/**
 * Cadastro de Lote de concessão (T-166). Já nasce no padrão T-165: painel
 * flutuante, arrastável e redimensionável, aberto por pílula — os demais
 * cadastros admin ainda usam acordeão inline e migram na T-165 f3.
 */
export function NovoLotePanel({ projetos }: NovoLotePanelProps) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [projetoId, setProjetoId] = useState(projetos[0]?.id ?? "");
  const [codigo, setCodigo] = useState("");
  const [descricao, setDescricao] = useState("");
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string) =>
    state && !state.ok ? state.fieldErrors?.[field] : undefined;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const result = await criarLoteConcessaoAction({
          projeto_id: projetoId,
          codigo,
          descricao,
        });
        setState(result);
        if (result.ok) {
          setCodigo("");
          setDescricao("");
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
      title="Cadastrar novo lote"
      subtitle="O lote agrupa as obras de uma concessão, conforme as obrigações do PER."
      ctaLabel="+ Novo lote"
      open={aberto}
      onOpenChange={setAberto}
      testId="novo-lote-panel"
    >
      {projetos.length === 0 ? (
        <p className="text-app-body text-lichen">
          Cadastre uma concessão em Projetos antes de criar lotes.
        </p>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <label className="block">
            <span className={labelCls}>Concessão</span>
            <select
              value={projetoId}
              onChange={(e) => setProjetoId(e.target.value)}
              className={inputClsData}
              data-testid="novo-lote-projeto"
            >
              {projetos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nome}
                </option>
              ))}
            </select>
            {fieldError("projeto_id") && <p className={errorCls}>{fieldError("projeto_id")}</p>}
          </label>

          <label className="block">
            <span className={labelCls}>Código</span>
            <input
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              maxLength={4}
              placeholder="L001"
              className={`${inputClsData} font-mono uppercase w-32`}
              data-testid="novo-lote-codigo"
            />
            <span className="block text-app-label text-mist mt-1">
              4 letras ou números, único dentro da concessão.
            </span>
            {fieldError("codigo") && <p className={errorCls}>{fieldError("codigo")}</p>}
          </label>

          <label className="block">
            <span className={labelCls}>Descrição</span>
            <input
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              maxLength={200}
              placeholder="ex.: Lote 1 — BR-116/BA, trecho norte"
              className={inputClsData}
              data-testid="novo-lote-descricao"
            />
            {fieldError("descricao") && <p className={errorCls}>{fieldError("descricao")}</p>}
          </label>

          {state && !state.ok && !state.fieldErrors && (
            <p className={errorCls} role="alert">{state.error}</p>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap"
              data-testid="novo-lote-salvar"
            >
              <NovoIcon width={20} height={20} />
              {pending ? "Criando…" : "Criar lote"}
            </button>
          </div>
        </form>
      )}
    </FormPanel>
  );
}
