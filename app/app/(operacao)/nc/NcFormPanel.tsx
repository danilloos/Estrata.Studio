"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { FormPanel } from "@/components/ui/FormPanel";
import { inputClsData } from "@/components/ui/inputCls";
import { ORIGEM_NC_LABEL, ORIGENS_NC_MANUAIS } from "@/lib/tarefa/nc/status";
import type { NcActionState } from "./actions";

/**
 * Cadastro de NC manual (T-218 f1, D24/D25): painel flutuante sobre o quadro.
 * Some para o leitor (`FormPanel` sem `somenteEscrita={false}`).
 * Prazo em branco = abertura + 15 dias (o banco aplica).
 */

const labelCls = "block text-app-label font-semibold text-lichen uppercase tracking-wide";

export function NcFormPanel({
  action,
}: {
  action: (prev: NcActionState, formData: FormData) => Promise<NcActionState>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<NcActionState>(null);
  const [pending, setPending] = useState(false);

  const fe = (campo: string) => (state && !state.ok ? state.fieldErrors?.[campo] : undefined);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setPending(true);
    setState(null);
    try {
      const r = await action(null, new FormData(form));
      setState(r);
      if (r?.ok) {
        form.reset();
        setOpen(false);
        router.refresh();
      }
    } catch (err) {
      // Sessão caída: o aviso de sessão expirada cuida; senão, falha de rede.
      if (!avisarSeSessaoExpirada(err)) setState({ ok: false, error: "Falha de rede. Tente de novo." });
    } finally {
      setPending(false);
    }
  }

  return (
    <FormPanel title="Nova não conformidade" subtitle="A NC nasce na etapa Aberta, com prazo de 15 dias." ctaLabel="+ Nova NC" open={open} onOpenChange={setOpen} testId="nc-form-panel">
      <form onSubmit={onSubmit} noValidate className="space-y-4" data-testid="nc-form">
        {state && !state.ok && state.error && (
          <p role="alert" data-testid="nc-form-erro" className="p-2 rounded bg-status-block-bg text-app-body text-status-block-text">
            {state.error}
          </p>
        )}
        <div>
          <label htmlFor="nc-titulo" className={labelCls}>Título</label>
          <input id="nc-titulo" name="titulo" type="text" className={inputClsData} data-testid="nc-input-titulo" />
          {fe("titulo") && <p className="mt-1 text-app-label text-status-block-text">{fe("titulo")}</p>}
        </div>
        <div>
          <label htmlFor="nc-descricao" className={labelCls}>Descrição</label>
          <textarea id="nc-descricao" name="descricao" rows={3} maxLength={2000} className={inputClsData} />
          {fe("descricao") && <p className="mt-1 text-app-label text-status-block-text">{fe("descricao")}</p>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="nc-origem" className={labelCls}>Origem</label>
            <select id="nc-origem" name="origem_nc" defaultValue="inspecao_campo" className={inputClsData} data-testid="nc-input-origem">
              {ORIGENS_NC_MANUAIS.map((o) => (
                <option key={o} value={o}>{ORIGEM_NC_LABEL[o]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="nc-referencia" className={labelCls}>Referência</label>
            <input id="nc-referencia" name="referencia" type="text" placeholder="Ofício, relatório, trecho…" className={inputClsData} />
          </div>
          <div>
            <label htmlFor="nc-prioridade" className={labelCls}>Prioridade</label>
            <select id="nc-prioridade" name="prioridade" defaultValue="alta" className={inputClsData}>
              <option value="baixa">Baixa</option>
              <option value="media">Média</option>
              <option value="alta">Alta</option>
              <option value="urgente">Urgente</option>
            </select>
          </div>
          <div>
            <label htmlFor="nc-prazo" className={labelCls}>Prazo</label>
            <input id="nc-prazo" name="prazo" type="date" className={inputClsData} />
            {fe("prazo") && <p className="mt-1 text-app-label text-status-block-text">{fe("prazo")}</p>}
          </div>
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={pending} className="btn btn-fill btn-sm" data-testid="nc-form-salvar">
            {pending ? "Abrindo…" : "Abrir NC"}
          </button>
        </div>
      </form>
    </FormPanel>
  );
}
