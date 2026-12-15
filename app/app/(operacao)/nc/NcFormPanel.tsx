"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { FormPanel } from "@/components/ui/FormPanel";
import { inputClsData } from "@/components/ui/inputCls";
import { AvisoRascunho, ConfirmarDescarte, IndicadorRascunho } from "@/components/rascunho/RascunhoUi";
import { CAMPOS_NC, sanearNc } from "@/lib/rascunho/formularios";
import { useRascunho } from "@/lib/rascunho/useRascunho";
import { ORIGEM_NC_LABEL, ORIGENS_NC_MANUAIS } from "@/lib/tarefa/nc/status";
import type { NcActionState } from "./actions";

/**
 * Cadastro de NC manual (T-218 f1, D24/D25): painel flutuante sobre o quadro.
 * Some para o leitor (`FormPanel` sem `somenteEscrita={false}`).
 * Prazo em branco = abertura + 15 dias (o banco aplica).
 *
 * Rascunho automático (só no aparelho): o formulário vive num subcomponente que monta quando o painel abre,
 * então cada abertura procura o rascunho. Esc, clique fora e "X" só fecham (o rascunho fica); "Cancelar"
 * com algo digitado pergunta antes de apagar; salvar com sucesso apaga.
 */

const labelCls = "block text-app-label font-semibold text-lichen uppercase tracking-wide";

const VAZIO: Record<string, string> = { titulo: "", descricao: "", origem_nc: "inspecao_campo", referencia: "", prioridade: "alta", prazo: "" };

type Acao = (prev: NcActionState, formData: FormData) => Promise<NcActionState>;

export function NcFormPanel({ action }: { action: Acao }) {
  const [open, setOpen] = useState(false);
  return (
    <FormPanel title="Nova não conformidade" subtitle="A NC nasce na etapa Aberta, com prazo de 15 dias." ctaLabel="+ Nova NC" open={open} onOpenChange={setOpen} testId="nc-form-panel">
      <NcFormulario action={action} aoFechar={() => setOpen(false)} />
    </FormPanel>
  );
}

/** Campos de texto, data e escolha do formulário (nada de arquivo: a NC manual não tem). */
function coletar(form: HTMLFormElement): Record<string, string> {
  const v: Record<string, string> = {};
  for (const [k, x] of new FormData(form).entries()) if (typeof x === "string") v[k] = x;
  return v;
}

function NcFormulario({ action, aoFechar }: { action: Acao; aoFechar: () => void }) {
  const router = useRouter();
  const [state, setState] = useState<NcActionState>(null);
  const [pending, setPending] = useState(false);
  const [inicial, setInicial] = useState(VAZIO);
  const [chave, setChave] = useState(0);
  const [valores, setValores] = useState<Record<string, unknown>>(VAZIO);
  const [confirmando, setConfirmando] = useState(false);
  const rascunho = useRascunho({ form: "nc", alvo: null, ativo: true, valores, campos: CAMPOS_NC });

  const fe = (campo: string) => (state && !state.ok ? state.fieldErrors?.[campo] : undefined);

  // Depois de "Continuar rascunho" o formulário é remontado com os valores: o foco vai ao primeiro campo.
  useEffect(() => {
    if (chave > 0) document.getElementById("nc-titulo")?.focus();
  }, [chave]);

  function continuarRascunho() {
    const guardado = rascunho.continuar();
    if (!guardado) return;
    const novo = { ...VAZIO, ...sanearNc(guardado) };
    setInicial(novo);
    setValores(novo);
    setChave((k) => k + 1);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setPending(true);
    setState(null);
    try {
      const r = await action(null, new FormData(form));
      setState(r);
      if (r?.ok) {
        rascunho.apagar();
        form.reset();
        aoFechar();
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
    <div className="space-y-4">
      {rascunho.aviso && <AvisoRascunho salvoEm={rascunho.aviso.salvoEm} aoContinuar={continuarRascunho} aoDescartar={rascunho.descartarAviso} />}
      <form key={chave} onSubmit={onSubmit} onChange={(e) => setValores(coletar(e.currentTarget))} noValidate className="space-y-4" data-testid="nc-form">
        {state && !state.ok && state.error && (
          <p role="alert" data-testid="nc-form-erro" className="p-2 rounded bg-status-block-bg text-app-body text-status-block-text">
            {state.error}
          </p>
        )}
        <div>
          <label htmlFor="nc-titulo" className={labelCls}>Título</label>
          <input id="nc-titulo" name="titulo" type="text" defaultValue={inicial.titulo} className={inputClsData} data-testid="nc-input-titulo" />
          {fe("titulo") && <p className="mt-1 text-app-label text-status-block-text">{fe("titulo")}</p>}
        </div>
        <div>
          <label htmlFor="nc-descricao" className={labelCls}>Descrição</label>
          <textarea id="nc-descricao" name="descricao" rows={3} maxLength={2000} defaultValue={inicial.descricao} className={inputClsData} />
          {fe("descricao") && <p className="mt-1 text-app-label text-status-block-text">{fe("descricao")}</p>}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="nc-origem" className={labelCls}>Origem</label>
            <select id="nc-origem" name="origem_nc" defaultValue={inicial.origem_nc} className={inputClsData} data-testid="nc-input-origem">
              {ORIGENS_NC_MANUAIS.map((o) => (
                <option key={o} value={o}>{ORIGEM_NC_LABEL[o]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="nc-referencia" className={labelCls}>Referência</label>
            <input id="nc-referencia" name="referencia" type="text" placeholder="Ofício, relatório, trecho…" defaultValue={inicial.referencia} className={inputClsData} />
          </div>
          <div>
            <label htmlFor="nc-prioridade" className={labelCls}>Prioridade</label>
            <select id="nc-prioridade" name="prioridade" defaultValue={inicial.prioridade} className={inputClsData}>
              <option value="baixa">Baixa</option>
              <option value="media">Média</option>
              <option value="alta">Alta</option>
              <option value="urgente">Urgente</option>
            </select>
          </div>
          <div>
            <label htmlFor="nc-prazo" className={labelCls}>Prazo</label>
            <input id="nc-prazo" name="prazo" type="date" defaultValue={inicial.prazo} className={inputClsData} />
            {fe("prazo") && <p className="mt-1 text-app-label text-status-block-text">{fe("prazo")}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <IndicadorRascunho salvoEm={rascunho.salvoEm} />
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={() => (rascunho.temAlgo() ? setConfirmando(true) : aoFechar())} className="btn btn-outline btn-sm" data-testid="nc-form-cancelar">
              Cancelar
            </button>
            <button type="submit" disabled={pending} className="btn btn-fill btn-sm" data-testid="nc-form-salvar">
              {pending ? "Abrindo…" : "Abrir NC"}
            </button>
          </div>
        </div>
      </form>
      <ConfirmarDescarte
        open={confirmando}
        onOpenChange={setConfirmando}
        aoDescartar={() => {
          rascunho.apagar();
          aoFechar();
        }}
      />
    </div>
  );
}
