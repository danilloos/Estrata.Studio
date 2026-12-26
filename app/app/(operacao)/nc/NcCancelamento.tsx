"use client";

import { useState } from "react";
import { inputClsData } from "@/components/ui/inputCls";
import { AnularIcon, EnviarLinkIcon, FecharIcon, ReprovarIcon, ValidarIcon, VoltarIcon } from "@/components/icons/acao";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { formatTimestamp } from "@/lib/domain/format";
import type { NcCard } from "@/lib/tarefa/nc/queries";
import { estadoPedidoParaUsuario, type PedidoCancelamentoNc } from "@/lib/tarefa/nc/cancelamento";
import {
  CATEGORIAS_CANCELAMENTO_NC,
  CATEGORIA_CANCELAMENTO_NC_LABEL,
  LIMITE_TEXTO_PEDIDO_NC,
  type PedidoCancelamentoEntrada,
} from "@/lib/tarefa/nc/status";
import type { NcActionState } from "./actions";

/**
 * Cancelamento de NC com segunda pessoa (0230, decisão do dono). Quem pede não confere o próprio pedido:
 * outro gestor da obra ou o administrador confirma ou recusa. O prazo da NC continua correndo enquanto espera.
 */

const labelCls = "block text-app-label font-semibold text-lichen uppercase tracking-wide";

export interface NcCancelamentoProps {
  nc: NcCard;
  userId: string;
  podeGerir: boolean;
  pedido: PedidoCancelamentoNc | null;
  ultimaRecusa: PedidoCancelamentoNc | null;
  /** Quantas pessoas, além de quem pede, poderiam conferir. `null` = não deu para saber. */
  outrosDecisores: number | null;
  /** Outras NC da obra, para a categoria "Duplicada" dizer qual NC esta duplica. */
  candidatasDuplicada: { id: string; numero: string | null; titulo: string }[];
  pedir: (tarefaId: string, entrada: PedidoCancelamentoEntrada) => Promise<NcActionState>;
  decidir: (tarefaId: string, pedidoId: string, aceitar: boolean, nota?: string) => Promise<NcActionState>;
  retirar: (tarefaId: string, pedidoId: string) => Promise<NcActionState>;
  onFeito: () => void;
}

const VAZIO: PedidoCancelamentoEntrada = { categoria: "", motivo: "", evidencia: "", duplicadaId: "" };

function Resumo({ p }: { p: PedidoCancelamentoNc }) {
  return (
    <dl className="grid grid-cols-1 gap-2 text-app-body text-forest-ink" data-testid="nc-pedido-resumo">
      <div>
        <dt className={labelCls}>Pedido por</dt>
        <dd>
          {p.solicitado_por_nome ?? "Pessoa removida"} em {formatTimestamp(p.solicitado_em)}
        </dd>
      </div>
      <div>
        <dt className={labelCls}>Categoria</dt>
        <dd>
          {CATEGORIA_CANCELAMENTO_NC_LABEL[p.categoria]}
          {p.nc_duplicada_id && (
            <>
              {" · duplica a "}
              <a href={`/nc?nc=${p.nc_duplicada_id}`} className="underline">{p.nc_duplicada_numero ?? "outra NC"}</a>
            </>
          )}
        </dd>
      </div>
      <div>
        <dt className={labelCls}>Motivo</dt>
        <dd className="whitespace-pre-wrap">{p.motivo}</dd>
      </div>
      <div>
        <dt className={labelCls}>Evidência</dt>
        <dd className="whitespace-pre-wrap">{p.evidencia}</dd>
      </div>
    </dl>
  );
}

export function NcCancelamento({
  nc,
  userId,
  podeGerir,
  pedido,
  ultimaRecusa,
  outrosDecisores,
  candidatasDuplicada,
  pedir,
  decidir,
  retirar,
  onFeito,
}: NcCancelamentoProps) {
  const [aberto, setAberto] = useState(false);
  const [recusando, setRecusando] = useState(false);
  const [entrada, setEntrada] = useState<PedidoCancelamentoEntrada>(VAZIO);
  const [nota, setNota] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pendente, setPendente] = useState(false);

  const terminal = nc.etapa_nc === "encerrada" || nc.etapa_nc === "cancelada";
  const estado = estadoPedidoParaUsuario(pedido, userId, podeGerir, outrosDecisores ?? 1);
  const semOutraPessoa = outrosDecisores === 0;

  async function executar(fn: () => Promise<NcActionState>, aoOk?: () => void) {
    setPendente(true);
    setErro(null);
    setErros({});
    try {
      const r = await fn();
      if (r?.ok) {
        aoOk?.();
        onFeito();
        return;
      }
      setErro(r?.error ?? "Não foi possível concluir.");
      if (r && !r.ok && r.fieldErrors) setErros(r.fieldErrors);
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede. Tente de novo.");
    } finally {
      setPendente(false);
    }
  }

  const set = <K extends keyof PedidoCancelamentoEntrada>(k: K, v: PedidoCancelamentoEntrada[K]) =>
    setEntrada((e) => ({ ...e, [k]: v, ...(k === "categoria" && v !== "duplicada" ? { duplicadaId: "" } : {}) }));
  const erroCampo = (k: string) =>
    erros[k] ? <p className="mt-1 text-app-label text-status-block-text">{erros[k]}</p> : null;
  const cls = (k: string) => `${inputClsData} ${erros[k] ? "border-status-block-dot!" : ""}`;

  if (terminal) return null;
  if (!pedido && !podeGerir && !ultimaRecusa) return null;

  return (
    <section className="space-y-3 rounded border border-data p-3" data-testid="nc-cancelamento">
      {erro && (
        <p role="alert" data-testid="nc-cancelamento-erro" className="p-2 rounded bg-status-block-bg text-app-body text-status-block-text">
          {erro}
        </p>
      )}

      {pedido ? (
        <>
          <h3 className={labelCls}>Cancelamento em conferência</h3>
          <Resumo p={pedido} />
          <p className="text-app-label text-lichen">O prazo da NC continua correndo enquanto o pedido espera.</p>

          {estado.tipo === "solicitante" && (
            <>
              <p className="text-app-body text-forest-ink" data-testid="nc-pedido-outra-pessoa">
                Outra pessoa precisa conferir este pedido. A NC só é cancelada se ela confirmar.
              </p>
              {semOutraPessoa && (
                <p className="text-app-body text-status-warn-text" data-testid="nc-pedido-sem-decisor">
                  Hoje não há outra pessoa que possa conferir. A NC continua aberta até outro gestor da obra ou o
                  administrador do cliente entrar na obra.
                </p>
              )}
              <button
                type="button"
                className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap"
                disabled={pendente}
                data-testid="nc-btn-retirar-pedido"
                onClick={() => void executar(() => retirar(nc.id, pedido.id))}
              >
                <VoltarIcon width={20} height={20} />
                Retirar pedido
              </button>
            </>
          )}

          {estado.tipo === "decisor" && (
            <div className="space-y-2">
              {recusando && (
                <div>
                  <label htmlFor="nc-nota-recusa" className={labelCls}>Por que recusa o pedido</label>
                  <textarea
                    id="nc-nota-recusa"
                    rows={3}
                    maxLength={LIMITE_TEXTO_PEDIDO_NC}
                    value={nota}
                    onChange={(e) => setNota(e.target.value)}
                    className={cls("nota")}
                    data-testid="nc-input-nota-recusa"
                  />
                  {erroCampo("nota")}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-end gap-2">
                {!recusando && (
                  <button
                    type="button"
                    className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap"
                    disabled={pendente}
                    data-testid="nc-btn-confirmar-cancelamento"
                    onClick={() => void executar(() => decidir(nc.id, pedido.id, true))}
                  >
                    <ValidarIcon width={20} height={20} />
                    Confirmar cancelamento
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap"
                  disabled={pendente}
                  data-testid="nc-btn-recusar-pedido"
                  onClick={() => (recusando ? void executar(() => decidir(nc.id, pedido.id, false, nota)) : setRecusando(true))}
                >
                  <ReprovarIcon width={20} height={20} />
                  Recusar pedido
                </button>
              </div>
            </div>
          )}

          {estado.tipo === "leitor" && (
            <p className="text-app-label text-lichen">Só o gestor da obra ou o administrador conferem este pedido.</p>
          )}
        </>
      ) : (
        <>
          {ultimaRecusa && (
            <div className="space-y-1" data-testid="nc-pedido-recusado">
              <h3 className={labelCls}>Último pedido recusado</h3>
              <p className="text-app-body text-forest-ink">
                {ultimaRecusa.decidido_por_nome ?? "Outra pessoa"} recusou o pedido de {ultimaRecusa.solicitado_por_nome ?? "um gestor"}
                {ultimaRecusa.decidido_em ? ` em ${formatTimestamp(ultimaRecusa.decidido_em)}` : ""}.
              </p>
              {ultimaRecusa.nota_decisao && <p className="whitespace-pre-wrap text-app-body text-forest-ink">{ultimaRecusa.nota_decisao}</p>}
            </div>
          )}

          {podeGerir && !aberto && (
            <button
              type="button"
              className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap"
              disabled={pendente}
              data-testid="nc-btn-pedir-cancelamento"
              onClick={() => setAberto(true)}
            >
              <AnularIcon width={20} height={20} />
              Pedir cancelamento
            </button>
          )}

          {podeGerir && aberto && (
            <div className="space-y-3" data-testid="nc-form-cancelamento">
              <p className="text-app-body text-forest-ink">
                Outra pessoa (outro gestor da obra ou o administrador) precisa conferir. A NC só é cancelada se ela confirmar.
              </p>
              {semOutraPessoa && (
                <p className="text-app-body text-status-warn-text" data-testid="nc-pedido-sem-decisor">
                  Hoje não há outra pessoa que possa conferir. Se você enviar, a NC continua aberta até outro gestor da
                  obra ou o administrador do cliente entrar na obra.
                </p>
              )}
              <div>
                <label htmlFor="nc-cancel-categoria" className={labelCls}>Categoria</label>
                <select
                  id="nc-cancel-categoria"
                  value={entrada.categoria}
                  onChange={(e) => set("categoria", e.target.value)}
                  className={cls("categoria")}
                  data-testid="nc-input-categoria"
                >
                  <option value="">Escolha…</option>
                  {CATEGORIAS_CANCELAMENTO_NC.map((c) => (
                    <option key={c} value={c}>{CATEGORIA_CANCELAMENTO_NC_LABEL[c]}</option>
                  ))}
                </select>
                {erroCampo("categoria")}
              </div>
              {entrada.categoria === "duplicada" && (
                <div>
                  <label htmlFor="nc-cancel-duplicada" className={labelCls}>NC que esta duplica</label>
                  <select
                    id="nc-cancel-duplicada"
                    value={entrada.duplicadaId}
                    onChange={(e) => set("duplicadaId", e.target.value)}
                    className={cls("duplicadaId")}
                    data-testid="nc-input-duplicada"
                  >
                    <option value="">Escolha…</option>
                    {candidatasDuplicada.map((c) => (
                      <option key={c.id} value={c.id}>{`${c.numero ?? "sem número"} · ${c.titulo}`}</option>
                    ))}
                  </select>
                  {erroCampo("duplicadaId")}
                </div>
              )}
              <div>
                <label htmlFor="nc-cancel-motivo" className={labelCls}>Motivo</label>
                <textarea
                  id="nc-cancel-motivo"
                  rows={3}
                  maxLength={LIMITE_TEXTO_PEDIDO_NC}
                  value={entrada.motivo}
                  onChange={(e) => set("motivo", e.target.value)}
                  className={cls("motivo")}
                  data-testid="nc-input-cancel-motivo"
                />
                {erroCampo("motivo")}
              </div>
              <div>
                <label htmlFor="nc-cancel-evidencia" className={labelCls}>Evidência</label>
                <textarea
                  id="nc-cancel-evidencia"
                  rows={3}
                  maxLength={LIMITE_TEXTO_PEDIDO_NC}
                  value={entrada.evidencia}
                  onChange={(e) => set("evidencia", e.target.value)}
                  className={cls("evidencia")}
                  data-testid="nc-input-cancel-evidencia"
                />
                {erroCampo("evidencia")}
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap"
                  disabled={pendente}
                  onClick={() => {
                    setAberto(false);
                    setEntrada(VAZIO);
                    setErros({});
                    setErro(null);
                  }}
                >
                  <FecharIcon width={20} height={20} />
                  Desistir
                </button>
                <button
                  type="button"
                  className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap"
                  disabled={pendente}
                  data-testid="nc-btn-enviar-pedido"
                  onClick={() => void executar(() => pedir(nc.id, entrada), () => { setAberto(false); setEntrada(VAZIO); })}
                >
                  <EnviarLinkIcon width={20} height={20} />
                  Enviar pedido
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
