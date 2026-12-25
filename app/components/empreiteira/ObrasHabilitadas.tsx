"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import {
  habilitarEmpreiteiraAction,
  atualizarHabilitacaoAction,
  encerrarHabilitacaoAction,
  type HabilitacaoActionState,
} from "@/lib/empreiteira/habilitacao_actions";
import type { HabilitacaoRow } from "@/lib/empreiteira/habilitacao_schema";
import { situacaoHabilitacao, SITUACAO_HABILITACAO_LABEL, type SituacaoHabilitacao } from "@/lib/domain/habilitacao";
import { formatDate } from "@/lib/domain/format";
import { inputCls } from "@/components/ui/inputCls";
import { EditarIcon, SalvarIcon } from "@/components/icons/acao";

/**
 * "Obras habilitadas" no cadastro da empreiteira (T-250.2e, DECISÃO-75): o admin
 * do cliente e o gestor da obra habilitam a empreiteira em cada obra, com
 * vigência (início, fim opcional) e contrato opcional. Só aí o fiscal da usina
 * consegue cadastrar caminhão dela. Encerrar grava o fim = hoje (não apaga).
 *
 * `obrasHabilitaveis` vem de `podeHabilitarEmpreiteira` (a mesma função das
 * actions): sem nenhuma, a seção é só leitura.
 */
export interface ObrasHabilitadasProps {
  empreiteiraId: string;
  habilitacoes: HabilitacaoRow[];
  obrasHabilitaveis: { id: string; nome: string }[];
  /** AAAA-MM-DD, calculado no servidor. */
  hoje: string;
}

const ROTULO = "block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5";
const CAMPO = "min-h-[48px]";

const TOM: Record<SituacaoHabilitacao, string> = {
  vigente: "bg-status-ok-bg text-status-ok-text",
  futura: "bg-status-warn-bg text-status-warn-text",
  vencida: "bg-status-block-bg text-status-block-text",
  encerrada: "bg-status-block-bg text-status-block-text",
};

/** Chave do formulário de habilitar; os demais usam o id da habilitação. */
const NOVO = "novo";
interface EstadoForm {
  erro?: string;
  campos: Record<string, string>;
}
const VAZIO: EstadoForm = { campos: {} };
const dataBr = (iso: string | null): string => formatDate(iso) ?? "—";

export function ObrasHabilitadas({ empreiteiraId, habilitacoes, obrasHabilitaveis, hoje }: ObrasHabilitadasProps) {
  const router = useRouter();
  const [editando, setEditando] = useState<string | null>(null);
  // Erros por formulário (chave = NOVO ou id da habilitação): um erro aparece onde nasceu.
  const [estado, setEstado] = useState<Record<string, EstadoForm>>({});
  const [pending, setPending] = useState(false);
  const podeAlguma = obrasHabilitaveis.length > 0;
  const obrasDoUsuario = new Set(obrasHabilitaveis.map((o) => o.id));
  const de = (chave: string): EstadoForm => estado[chave] ?? VAZIO;

  async function executar(chave: string, chamada: () => Promise<HabilitacaoActionState>, aoSucesso?: () => void) {
    setPending(true);
    setEstado((e) => ({ ...e, [chave]: VAZIO }));
    const falha = (erro: string, campos: Record<string, string> = {}) => setEstado((e) => ({ ...e, [chave]: { erro, campos } }));
    try {
      const r = await chamada();
      if (r?.ok) {
        aoSucesso?.();
        router.refresh();
        return;
      }
      const msg = r && !r.ok ? (r.error ?? "Falha ao salvar a habilitação.") : "Falha ao salvar a habilitação.";
      falha(msg, r && !r.ok ? (r.fieldErrors ?? {}) : {});
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) falha("Falha de rede. Confira a conexão e tente de novo.");
    } finally {
      setPending(false);
    }
  }

  const dados = (form: HTMLFormElement) => new FormData(form);

  return (
    <section className="space-y-4" data-testid="obras-habilitadas">
      <div>
        <h2 className="font-sans font-bold text-forest-ink text-lg">Obras habilitadas</h2>
        <p className="text-app-body text-lichen mt-1">
          O fiscal da usina só cadastra caminhão desta empreiteira numa obra em que ela esteja habilitada e vigente.
        </p>
      </div>

      {habilitacoes.length === 0 ? (
        <p className="text-app-body text-lichen">Nenhuma obra habilitada para esta empreiteira.</p>
      ) : (
        <ul className="space-y-3">
          {habilitacoes.map((h) => {
            const sit = situacaoHabilitacao(h, hoje);
            const podeGerir = obrasDoUsuario.has(h.obra_id);
            return (
              <li key={h.id} className="p-4 border border-subtle rounded-md bg-paper space-y-3" data-testid={`habilitacao-${h.id}`}>
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="font-sans font-semibold text-forest-ink">{h.obra_nome}</span>
                  <span className={clsx("px-2.5 py-1 rounded-full text-app-label font-semibold", TOM[sit])}>
                    {SITUACAO_HABILITACAO_LABEL[sit]}
                  </span>
                </div>
                <div className="text-app-body text-lichen">
                  {dataBr(h.data_inicio)} a {h.data_fim ? dataBr(h.data_fim) : "sem fim"}
                  {h.contrato_numero && <span> · contrato {h.contrato_numero}</span>}
                </div>
                {podeGerir && (
                  <div className="flex gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setEditando(editando === h.id ? null : h.id)}
                      className="px-4 min-h-[48px] rounded-md border border-subtle text-app-body font-semibold inline-flex items-center gap-2 whitespace-nowrap"
                    >
                      <EditarIcon width={20} height={20} />
                      Editar
                    </button>
                    {(sit === "vigente" || sit === "futura") && (
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => void executar(h.id, () => encerrarHabilitacaoAction(h.id))}
                        className="px-4 min-h-[48px] rounded-md border border-subtle text-app-body font-semibold disabled:opacity-50"
                      >
                        Encerrar habilitação
                      </button>
                    )}
                  </div>
                )}
                {de(h.id).erro && editando !== h.id && (
                  <p role="alert" className="text-app-body text-status-block-text">{de(h.id).erro}</p>
                )}
                {podeGerir && editando === h.id && (
                  <form
                    className="grid gap-3 sm:grid-cols-3"
                    data-testid={`habilitacao-edicao-${h.id}`}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void executar(h.id, () => atualizarHabilitacaoAction(null, dados(e.currentTarget)), () => setEditando(null));
                    }}
                  >
                    <input type="hidden" name="habilitacao_id" value={h.id} />
                    <div>
                      <label htmlFor={`ini-${h.id}`} className={ROTULO}>Início da vigência *</label>
                      <input id={`ini-${h.id}`} type="date" name="data_inicio" defaultValue={h.data_inicio ?? ""} className={`${inputCls(!!de(h.id).campos.data_inicio)} ${CAMPO}`} />
                      {de(h.id).campos.data_inicio && <p className="text-app-label text-status-block-text mt-1">{de(h.id).campos.data_inicio}</p>}
                    </div>
                    <div>
                      <label htmlFor={`fim-${h.id}`} className={ROTULO}>Fim da vigência</label>
                      <input id={`fim-${h.id}`} type="date" name="data_fim" defaultValue={h.data_fim ?? ""} className={`${inputCls(!!de(h.id).campos.data_fim)} ${CAMPO}`} />
                      {de(h.id).campos.data_fim && <p className="text-app-label text-status-block-text mt-1">{de(h.id).campos.data_fim}</p>}
                    </div>
                    <div>
                      <label htmlFor={`ct-${h.id}`} className={ROTULO}>Contrato</label>
                      <input id={`ct-${h.id}`} name="contrato_numero" defaultValue={h.contrato_numero ?? ""} className={`${inputCls(false)} ${CAMPO}`} />
                    </div>
                    <div className="sm:col-span-3 space-y-2">
                      {de(h.id).erro && <p role="alert" className="text-app-body text-status-block-text">{de(h.id).erro}</p>}
                      <button type="submit" disabled={pending} className="px-5 min-h-[48px] bg-forest-ink text-paper rounded-md font-semibold text-app-body disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap">
                        <SalvarIcon width={20} height={20} />
                        Salvar vigência
                      </button>
                    </div>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {podeAlguma && (
        <form
          className="p-4 border border-subtle rounded-md bg-paper grid gap-3 sm:grid-cols-2"
          data-testid="form-habilitar"
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            void executar(NOVO, () => habilitarEmpreiteiraAction(null, dados(form)), () => form.reset());
          }}
        >
          <input type="hidden" name="empreiteira_id" value={empreiteiraId} />
          <div className="sm:col-span-2">
            <label htmlFor="hab-obra" className={ROTULO}>Obra *</label>
            <select id="hab-obra" name="obra_id" defaultValue="" className={`${inputCls(!!de(NOVO).campos.obra_id)} ${CAMPO}`}>
              <option value="">Selecione…</option>
              {obrasHabilitaveis.map((o) => (
                <option key={o.id} value={o.id}>{o.nome}</option>
              ))}
            </select>
            {de(NOVO).campos.obra_id && <p className="text-app-label text-status-block-text mt-1">{de(NOVO).campos.obra_id}</p>}
          </div>
          <div>
            <label htmlFor="hab-ini" className={ROTULO}>Início da vigência *</label>
            <input id="hab-ini" type="date" name="data_inicio" className={`${inputCls(!!de(NOVO).campos.data_inicio)} ${CAMPO}`} />
            {de(NOVO).campos.data_inicio && <p className="text-app-label text-status-block-text mt-1">{de(NOVO).campos.data_inicio}</p>}
          </div>
          <div>
            <label htmlFor="hab-fim" className={ROTULO}>Fim da vigência</label>
            <input id="hab-fim" type="date" name="data_fim" className={`${inputCls(!!de(NOVO).campos.data_fim)} ${CAMPO}`} />
            {de(NOVO).campos.data_fim && <p className="text-app-label text-status-block-text mt-1">{de(NOVO).campos.data_fim}</p>}
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="hab-contrato" className={ROTULO}>Contrato (opcional)</label>
            <input id="hab-contrato" name="contrato_numero" className={`${inputCls(false)} ${CAMPO}`} />
          </div>
          <div className="sm:col-span-2 space-y-2">
            {de(NOVO).erro && <p role="alert" className="text-app-body text-status-block-text">{de(NOVO).erro}</p>}
            <button type="submit" disabled={pending} className="px-5 min-h-[56px] bg-forest-ink text-paper rounded-md font-semibold text-app-body disabled:opacity-50">
              Habilitar em obra
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
