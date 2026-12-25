"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import {
  arquivarTipoObraClienteAction,
  salvarTipoObraClienteAction,
} from "@/lib/admin/obra/tipo_actions";
import { FAMILIAS_OBRA } from "@/lib/domain/malha/tipos_obra";
import type { AdminActionState } from "@/lib/admin/_shared";
import { NovoTipoPanel } from "./NovaObraPanel";
import type { TipoObraCliente } from "@/lib/malha/queries";
import { inputClsData } from "@/components/ui/inputCls";
import { SalvarIcon } from "@/components/icons/acao";

const labelCls = "text-app-label font-medium text-lichen";
const errorCls = "text-app-label text-status-block-text mt-1";

/**
 * Gestão dos tipos de obra do cliente (T-169 f6, §3.3): renomear/arquivar na
 * listagem `/admin/tipos-obra` (criar fica no wizard e aqui também).
 * Arquivar é soft-delete: obras que usam o tipo continuam válidas.
 */
export function GestaoTiposObra({ tipos }: { tipos: TipoObraCliente[] }) {
  const router = useRouter();
  const [arquivando, setArquivando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function arquivar(id: string, nome: string) {
    setArquivando(id);
    setErro(null);
    const r = await arquivarTipoObraClienteAction(id);
    setArquivando(null);
    if (r.ok) router.refresh();
    else setErro(r.error ?? "Falha ao arquivar.");
  }

  return (
    <div className="rounded-card bg-paper elev-lattice p-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-app-h2 text-forest-ink">Tipos de obra do cliente</h2>
          <p className="mt-1 text-app-body text-lichen max-w-2xl">
            Somados ao catálogo fixo do PER. Arquivar não afeta as obras que já usam o tipo — ele
            só sai das listas de escolha.
          </p>
        </div>
        <NovoTipoPanel />
      </div>

      {tipos.length === 0 ? (
        <p className="mt-3 text-app-body text-lichen">Nenhum tipo do cliente cadastrado ainda.</p>
      ) : (
        <table className="mt-3 w-full border-collapse" data-testid="tipos-obra-tabela">
          <thead>
            <tr className="text-left text-app-eyebrow font-mono uppercase text-lichen">
              <th className="py-1.5 pr-3">Código</th>
              <th className="py-1.5 pr-3">Nome</th>
              <th className="py-1.5 pr-3">Família</th>
              <th className="py-1.5" />
            </tr>
          </thead>
          <tbody>
            {tipos.map((t) => (
              <tr key={t.id} className="data-border">
                <td className="py-1.5 pr-3 text-app-cell font-mono">{t.codigo}</td>
                <td className="py-1.5 pr-3 text-app-cell">{t.nome}</td>
                <td className="py-1.5 pr-3 text-app-cell">{rotuloFamilia(t.familia)}</td>
                <td className="py-1.5 text-right whitespace-nowrap">
                  <EditarTipoPanel tipo={t} />
                  <button
                    type="button"
                    className="ml-3 text-app-label underline text-status-block-text disabled:opacity-50"
                    disabled={arquivando === t.id}
                    onClick={() => void arquivar(t.id, t.nome)}
                    aria-label={`Arquivar tipo ${t.nome}`}
                  >
                    Arquivar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {erro && <p className={errorCls} role="alert">{erro}</p>}
    </div>
  );
}

function rotuloFamilia(familia: string): string {
  return FAMILIAS_OBRA.find((f) => f.chave === familia)?.rotulo ?? familia;
}

function EditarTipoPanel({ tipo }: { tipo: TipoObraCliente }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [codigo, setCodigo] = useState(tipo.codigo);
  const [nome, setNome] = useState(tipo.nome);
  const [familia, setFamilia] = useState(tipo.familia);
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);

  const erro = (campo: string) => (state && !state.ok ? state.fieldErrors?.[campo] : undefined);

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    void (async () => {
      try {
        const r = await salvarTipoObraClienteAction(tipo.id, { codigo, nome, familia });
        setState(r);
        if (r.ok) {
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
      title={`Editar tipo — ${tipo.nome}`}
      ctaLabel="Renomear"
      open={aberto}
      onOpenChange={setAberto}
      storageKey={`tipo-obra-editar-${tipo.id}`}
      testId={`editar-tipo-${tipo.codigo}`}
    >
      <form onSubmit={onSubmit} className="space-y-3">
        <label className="block">
          <span className={labelCls}>Código</span>
          <input className={`${inputClsData} font-mono`} value={codigo} onChange={(e) => setCodigo(e.target.value)} />
          {erro("codigo") && <p className={errorCls}>{erro("codigo")}</p>}
        </label>
        <label className="block">
          <span className={labelCls}>Nome</span>
          <input className={inputClsData} value={nome} onChange={(e) => setNome(e.target.value)} />
          {erro("nome") && <p className={errorCls}>{erro("nome")}</p>}
        </label>
        <label className="block">
          <span className={labelCls}>Família</span>
          <select className={inputClsData} value={familia} onChange={(e) => setFamilia(e.target.value)}>
            {FAMILIAS_OBRA.map((f) => (
              <option key={f.chave} value={f.chave}>
                {f.rotulo}
              </option>
            ))}
          </select>
          {erro("familia") && <p className={errorCls}>{erro("familia")}</p>}
        </label>
        {state && !state.ok && !state.fieldErrors && <p className={errorCls} role="alert">{state.error}</p>}
        <button type="submit" className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pending}>
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : "Salvar"}
        </button>
      </form>
    </FormPanel>
  );
}
