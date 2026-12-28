"use client";

import { useEffect, useRef, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { inputClsData } from "@/components/ui/inputCls";
import { FUSO_PADRAO, formatDate, formatTimestamp } from "@/lib/domain/format";
import type { NcCard } from "@/lib/tarefa/nc/queries";
import type { OcorrenciaNc, OcorrenciasResultado } from "@/lib/tarefa/nc/ocorrencias";
import {
  DISPOSICAO_NC_LABEL,
  DISPOSICOES_NC,
  ETAPAS_NC_ATIVAS,
  ETAPA_NC_LABEL,
  ORIGEM_NC_LABEL,
  ncVeioDeFicha,
  type DadosNc,
  type DisposicaoNc,
  type EtapaNc,
} from "@/lib/tarefa/nc/status";
import type { ConversaNcResultado, NcActionState } from "./actions";
import { EnviarLinkIcon, NovoIcon, SalvarIcon, ValidarIcon, VoltarIcon } from "@/components/icons/acao";
import { NcCancelamento, type NcCancelamentoProps } from "./NcCancelamento";
import { NcContestacao, type NcContestacaoProps } from "./NcContestacao";
import { NcConversa } from "./NcConversa";
import { NcLinhaDoTempo } from "./NcLinhaDoTempo";
import { ENCERRAR_COM_PEDIDO_NC } from "@/lib/tarefa/nc/cancelamento";
import type { LinhaDoTempoResultado } from "@/lib/tarefa/nc/contestacao";
import { fraseEncerrarComRepeticao, repeticaoEmAberto, repeticaoViva, type RepeticaoNc } from "@/lib/ficha/repeticao";
import { FICHA_STATUS_LABEL } from "@/lib/ficha/status";

/**
 * Painel da NC (T-218 f1, D31): campos da etapa + Avançar / Voltar / Encerrar /
 * Cancelar. Abre no campo que falta quando o arraste esbarra numa trava.
 * Quem só consulta vê os dados sem controle de escrita (D30, `podeMover`).
 */

export type NcCampos = Pick<
  DadosNc,
  | "disposicao"
  | "disposicao_justificativa"
  | "causa_raiz"
  | "acao_corretiva"
  | "evidencia_eficacia"
  | "motivo_cancelamento"
> & {
  /** 0230: só entra no envio quando a NC volta de etapa (banco antigo não tem a coluna). */
  motivo_retorno?: string | null;
};
type Campos = NcCampos;

const labelCls = "block text-app-label font-semibold text-lichen";

function camposDe(nc: NcCard): Campos {
  return {
    disposicao: nc.disposicao,
    disposicao_justificativa: nc.disposicao_justificativa,
    causa_raiz: nc.causa_raiz,
    acao_corretiva: nc.acao_corretiva,
    evidencia_eficacia: nc.evidencia_eficacia,
    motivo_cancelamento: nc.motivo_cancelamento,
  };
}

/** Link para outra NC no quadro; a cancelada só aparece com o filtro de canceladas ligado. */
function hrefNc(v: { id: string; etapa: EtapaNc }): string {
  return `/nc?nc=${v.id}${v.etapa === "cancelada" ? "&canceladas=1" : ""}`;
}

/** "Cancelada por Fulana em 09/12/2026 23:30", em horário de Brasília. Sem o dado guardado, só a situação. */
function quemTerminou(nc: NcCard): string {
  const cancelada = nc.etapa_nc === "cancelada";
  const nome = cancelada ? nc.cancelado_por_nome : nc.encerrado_por_nome;
  const quando = formatTimestamp((cancelada ? nc.cancelado_em : nc.encerrado_em) ?? null, FUSO_PADRAO);
  const partes = [cancelada ? "Cancelada" : "Encerrada", nome ? `por ${nome}` : null, quando ? `em ${quando}` : null];
  return `${partes.filter(Boolean).join(" ")}.`;
}

export interface NcPanelProps {
  nc: NcCard;
  /** Etapa de destino pendente (veio de um arraste barrado por campo faltando). */
  alvoInicial: EtapaNc | null;
  /** Campo a destacar ao abrir. */
  focoInicial: string | null;
  podeMover: boolean;
  podeGerir: boolean;
  onFechar: () => void;
  mover: (tarefaId: string, de: EtapaNc, para: EtapaNc, campos: Campos) => Promise<NcActionState>;
  salvar: (tarefaId: string, campos: Campos) => Promise<NcActionState>;
  /** Ocorrências da NC (DECISÃO-82): comentários com o código da carga e o link do ticket. */
  carregarOcorrencias?: (tarefaId: string) => Promise<OcorrenciasResultado>;
  /** 0230: pedido de cancelamento com segunda pessoa. Sem isto, o painel não oferece cancelar. */
  cancelamento?: Pick<
    NcCancelamentoProps,
    "userId" | "pedido" | "ultimaRecusa" | "outrosDecisores" | "candidatasDuplicada" | "pedir" | "decidir" | "retirar"
  >;
  /** 0230: passar a NC para outra pessoa da obra (só gestor ou administrador). */
  transferir?: { membros: { user_id: string; nome: string }[]; acao: (tarefaId: string, novoUserId: string) => Promise<NcActionState> };
  /** Recarrega os dados sem fechar o painel (pedido de cancelamento e troca de responsável). */
  onAtualizar?: () => void;
  /** 0242: contestação e pedido de reabertura, também em NC terminada. */
  contestacao?: Omit<NcContestacaoProps, "nc" | "podeGerir" | "onFeito">;
  /** 0242: abertura, trocas de etapa e NC ligadas, lidas quando o painel abre. */
  carregarLinhaDoTempo?: (tarefaId: string) => Promise<LinhaDoTempoResultado>;
  /** 0241: fichas que repetem o ensaio desta NC, e a ação que abre a próxima. */
  repeticoes?: RepeticaoNc[];
  repetir?: (tarefaId: string) => Promise<NcActionState>;
  /** Comentários e anexos, lidos quando o painel abre. */
  carregarConversa?: (tarefaId: string) => Promise<ConversaNcResultado>;
}

function Ocorrencias({ itens }: { itens: OcorrenciaNc[] }) {
  if (itens.length === 0) return null;
  return (
    <section className="space-y-2" data-testid="nc-ocorrencias">
      <h3 className={labelCls}>Ocorrências ({itens.length})</h3>
      <ul className="space-y-2 text-app-body text-forest-ink">
        {itens.map((o) => (
          <li key={o.id} className="border border-data rounded p-2">
            <p className="text-app-label text-lichen">
              {formatTimestamp(o.quando)}
              {o.codigo && o.href && (
                <>
                  {" · carga "}
                  <a href={o.href} className="font-mono underline">{o.codigo}</a>
                </>
              )}
            </p>
            <p className="whitespace-pre-wrap">{o.texto}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function NcPanel({
  nc,
  alvoInicial,
  focoInicial,
  podeMover,
  podeGerir,
  onFechar,
  mover,
  salvar,
  carregarOcorrencias,
  cancelamento,
  transferir,
  onAtualizar,
  contestacao,
  carregarLinhaDoTempo,
  repeticoes = [],
  repetir,
  carregarConversa,
}: NcPanelProps) {
  const [ocorrencias, setOcorrencias] = useState<OcorrenciaNc[]>([]);
  const [erroOcorrencias, setErroOcorrencias] = useState(false);
  useEffect(() => {
    if (!carregarOcorrencias) return;
    let vivo = true;
    // 4b-c: erro (do banco ou de rede) vira aviso, não lista vazia em silêncio.
    carregarOcorrencias(nc.id)
      .then((r) => {
        if (!vivo) return;
        setErroOcorrencias(!r.ok);
        setOcorrencias(r.ok ? r.itens : []);
      })
      .catch(() => vivo && setErroOcorrencias(true));
    return () => {
      vivo = false;
    };
  }, [carregarOcorrencias, nc.id]);
  const [campos, setCampos] = useState<Campos>(() => camposDe(nc));
  const [alvo, setAlvo] = useState<EtapaNc | null>(alvoInicial);
  const [erro, setErro] = useState<string | null>(null);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [pendente, setPendente] = useState(false);
  const refs = useRef<Record<string, HTMLElement | null>>({});

  const terminal = nc.etapa_nc === "encerrada" || nc.etapa_nc === "cancelada";
  const editavel = podeMover && !terminal;
  const i = ETAPAS_NC_ATIVAS.indexOf(nc.etapa_nc);
  const anterior = i > 0 ? ETAPAS_NC_ATIVAS[i - 1] : null;
  const proxima = i >= 0 && i < ETAPAS_NC_ATIVAS.length - 1 ? ETAPAS_NC_ATIVAS[i + 1] : null;
  // 0230: voltar de etapa pede o motivo escrito. O destino é o da volta pedida (arraste) ou a etapa anterior.
  const indiceAlvo = alvo ? ETAPAS_NC_ATIVAS.indexOf(alvo) : -1;
  const voltando = indiceAlvo >= 0 && indiceAlvo < i;
  const destinoVolta = voltando ? (alvo as EtapaNc) : anterior;
  const [novoResponsavel, setNovoResponsavel] = useState("");
  /** Há pedido de cancelamento esperando conferência: a NC não encerra enquanto ele não for decidido. */
  const pedidoEsperando = cancelamento?.pedido?.decisao === "pendente";
  /** 0241: ensaio repetido ainda sem resultado também segura o encerramento. */
  const semResultado = repeticaoEmAberto(repeticoes);
  const podeRepetir = repetir !== undefined && editavel && ncVeioDeFicha(nc) && !repeticaoViva(repeticoes);

  useEffect(() => {
    if (focoInicial) refs.current[focoInicial]?.focus();
  }, [focoInicial]);

  function set<K extends keyof Campos>(k: K, v: Campos[K]) {
    setCampos((c) => ({ ...c, [k]: v }));
  }

  /** Devolve `true` só quando a action deu certo (quem chama decide o que limpar). */
  async function executar(fn: () => Promise<NcActionState>, depois: "fechar" | "ficar"): Promise<boolean> {
    setPendente(true);
    setErro(null);
    setErros({});
    try {
      const r = await fn();
      if (r?.ok) {
        if (depois === "fechar") onFechar();
        return true;
      }
      setErro(r?.error ?? "Não foi possível concluir.");
      const fe = r && !r.ok ? r.fieldErrors : undefined;
      if (fe) {
        setErros(fe);
        const primeiro = Object.keys(fe)[0];
        if (primeiro) refs.current[primeiro]?.focus();
      }
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede. Tente de novo.");
    } finally {
      setPendente(false);
    }
    return false;
  }

  const irPara = (para: EtapaNc) => {
    if (para !== alvo) setAlvo(para);
    // A chave `motivo_retorno` só vai quando a NC volta: banco que ainda não recebeu a 0230 não a tem.
    const volta = ETAPAS_NC_ATIVAS.indexOf(para) < i;
    const { motivo_retorno, ...resto } = campos;
    void executar(() => mover(nc.id, nc.etapa_nc, para, volta ? { ...resto, motivo_retorno } : resto), "fechar");
  };

  const atualizar = onAtualizar ?? (() => undefined);
  // Com pedido esperando, a seção sobe para o alto (quem confere vê o pedido primeiro); senão fica no fim.
  const secaoCancelamento = cancelamento && <NcCancelamento nc={nc} podeGerir={podeGerir} onFeito={atualizar} {...cancelamento} />;

  // Pedido sem resposta sobe para o alto, como o de cancelamento.
  const contestacaoEsperando = contestacao?.itens.some((c) => c.decisao === "pendente") ?? false;
  const secaoContestacao = contestacao && <NcContestacao nc={nc} podeGerir={podeGerir} onFeito={atualizar} {...contestacao} />;

  const campoErro = (k: string) =>
    erros[k] ? <p className="mt-1 text-app-label text-status-block-text">{erros[k]}</p> : null;
  const cls = (k: string) =>
    `${inputClsData} ${erros[k] || focoInicial === k ? "border-status-block-dot!" : ""}`;

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onFechar()}
      titulo={`${nc.numero ?? "NC"} · ${nc.titulo}`}
      descricao={`${ETAPA_NC_LABEL[nc.etapa_nc]} · ${nc.obra_nome}`}
      maxW="2xl"
    >
      <div className="space-y-4 p-5" data-testid="nc-painel">
        {erro && (
          <p role="alert" data-testid="nc-painel-erro" className="p-2 rounded bg-status-block-bg text-app-body text-status-block-text">
            {erro}
          </p>
        )}

        <dl className="grid grid-cols-2 gap-3 text-app-body text-forest-ink">
          <div>
            <dt className={labelCls}>Origem</dt>
            <dd>{ORIGEM_NC_LABEL[nc.origem_nc]}{nc.referencia ? ` · ${nc.referencia}` : ""}</dd>
          </div>
          <div>
            <dt className={labelCls}>Prazo</dt>
            <dd>{nc.prazo ? formatDate(nc.prazo) : "—"}</dd>
          </div>
          <div className="col-span-2">
            <dt className={labelCls}>Responsável</dt>
            <dd>{nc.responsaveis.length > 0 ? nc.responsaveis.map((r) => r.nome).join(", ") : "Sem responsável"}</dd>
          </div>
          {nc.descricao && (
            <div className="col-span-2">
              <dt className={labelCls}>Descrição</dt>
              <dd className="whitespace-pre-wrap">{nc.descricao}</dd>
            </div>
          )}
          {nc.origem_href && (
            <div className="col-span-2">
              <a href={nc.origem_href} className="text-app-label text-forest-ink underline">Ver origem</a>
            </div>
          )}
        </dl>

        {terminal && (
          <p className="text-app-body text-forest-ink" data-testid="nc-quem-terminou">
            {quemTerminou(nc)}
          </p>
        )}

        {(nc.anterior || nc.proxima) && (
          <ul className="space-y-1 text-app-body text-forest-ink" data-testid="nc-ligadas">
            {nc.anterior && (
              <li>
                {"Veio depois da "}
                <a href={hrefNc(nc.anterior)} className="underline">{nc.anterior.numero ?? "NC"}</a>
                {` (${ETAPA_NC_LABEL[nc.anterior.etapa].toLowerCase()}).`}
              </li>
            )}
            {nc.proxima && (
              <li>
                {"A ficha foi reprovada de novo: "}
                <a href={hrefNc(nc.proxima)} className="underline">{nc.proxima.numero ?? "NC"}</a>
                {` (${ETAPA_NC_LABEL[nc.proxima.etapa].toLowerCase()}).`}
              </li>
            )}
          </ul>
        )}

        {erroOcorrencias ? (
          <p role="alert" className="p-2 rounded bg-status-warn-bg text-app-body text-status-warn-text">
            Não foi possível carregar as ocorrências.
          </p>
        ) : (
          <Ocorrencias itens={ocorrencias} />
        )}

        {(repeticoes.length > 0 || podeRepetir) && (
          <section className="space-y-2" data-testid="nc-repeticoes">
            <h3 className={labelCls}>Ensaio repetido</h3>
            {repeticoes.map((r) => (
              <p key={r.id} className="text-app-body text-forest-ink">
                <a href={`/fichas/${r.id}`} className="underline">{r.codigo ?? "Ficha nova"}</a>
                {`: ${FICHA_STATUS_LABEL[r.status]}`}
              </p>
            ))}
            {podeRepetir && (
              <>
                <p className="text-app-body text-forest-ink">
                  Abre uma ficha nova do mesmo ensaio, sem as medidas. A NC só encerra depois do resultado dela.
                </p>
                <button type="button" className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pendente} data-testid="nc-btn-repetir"
                  onClick={() => void executar(() => repetir(nc.id), "ficar").then((deuCerto) => { if (deuCerto) atualizar(); })}>
                  <NovoIcon width={20} height={20} />
                  Repetir ensaio
                </button>
              </>
            )}
          </section>
        )}

        {contestacaoEsperando && secaoContestacao}
        {pedidoEsperando && secaoCancelamento}

        <fieldset disabled={!editavel || pendente} className="space-y-4">
          <div>
            <label htmlFor="nc-disposicao" className={labelCls}>Disposição</label>
            <select
              id="nc-disposicao"
              ref={(el) => { refs.current.disposicao = el; }}
              value={campos.disposicao ?? ""}
              onChange={(e) => set("disposicao", (e.target.value || null) as DisposicaoNc | null)}
              className={cls("disposicao")}
              data-testid="nc-input-disposicao"
            >
              <option value="">Escolha…</option>
              {DISPOSICOES_NC.map((d) => (
                <option key={d} value={d}>{DISPOSICAO_NC_LABEL[d]}</option>
              ))}
            </select>
            {campoErro("disposicao")}
          </div>
          <Area id="disposicao_justificativa" rotulo="Justificativa técnica da disposição" valor={campos.disposicao_justificativa} onChange={(v) => set("disposicao_justificativa", v)} refs={refs} cls={cls} erro={campoErro("disposicao_justificativa")} />
          <Area id="causa_raiz" rotulo="Causa raiz" valor={campos.causa_raiz} onChange={(v) => set("causa_raiz", v)} refs={refs} cls={cls} erro={campoErro("causa_raiz")} />
          <Area id="acao_corretiva" rotulo="Ação corretiva" valor={campos.acao_corretiva} onChange={(v) => set("acao_corretiva", v)} refs={refs} cls={cls} erro={campoErro("acao_corretiva")} />
          <Area id="evidencia_eficacia" rotulo="Evidência de eficácia" valor={campos.evidencia_eficacia} onChange={(v) => set("evidencia_eficacia", v)} refs={refs} cls={cls} erro={campoErro("evidencia_eficacia")} />
          {voltando && (
            <Area id="motivo_retorno" rotulo={`Por que a NC volta para ${ETAPA_NC_LABEL[destinoVolta as EtapaNc]}`} valor={campos.motivo_retorno ?? null} onChange={(v) => set("motivo_retorno", v)} refs={refs} cls={cls} erro={campoErro("motivo_retorno")} />
          )}
        </fieldset>

        {nc.etapa_nc === "cancelada" && nc.motivo_cancelamento && (
          <div data-testid="nc-motivo-cancelamento">
            <p className={labelCls}>Motivo do cancelamento</p>
            <p className="whitespace-pre-wrap text-app-body text-forest-ink">{nc.motivo_cancelamento}</p>
          </div>
        )}

        {transferir && podeGerir && !terminal && (
          <div className="space-y-2" data-testid="nc-transferir">
            <label htmlFor="nc-novo-responsavel" className={labelCls}>Passar a NC para</label>
            <div className="flex flex-wrap items-center gap-2">
              <select
                id="nc-novo-responsavel"
                value={novoResponsavel}
                onChange={(e) => setNovoResponsavel(e.target.value)}
                className={`${inputClsData} max-w-xs`}
                data-testid="nc-input-novo-responsavel"
              >
                <option value="">Escolha a pessoa…</option>
                {transferir.membros.map((m) => (
                  <option key={m.user_id} value={m.user_id}>{m.nome}</option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap"
                disabled={pendente || !novoResponsavel}
                data-testid="nc-btn-transferir"
                onClick={() => void executar(() => transferir.acao(nc.id, novoResponsavel), "ficar").then((deuCerto) => { if (deuCerto) { setNovoResponsavel(""); atualizar(); } })}
              >
                <EnviarLinkIcon width={20} height={20} />
                Passar a NC
              </button>
            </div>
          </div>
        )}

        {!pedidoEsperando && secaoCancelamento}
        {!contestacaoEsperando && secaoContestacao}

        {carregarLinhaDoTempo && (
          <NcLinhaDoTempo key={contestacao?.itens.map((c) => c.decisao).join()} ncId={nc.id} carregar={carregarLinhaDoTempo} />
        )}

        {carregarConversa && <NcConversa nc={nc} carregar={carregarConversa} onMudou={atualizar} />}

        {terminal && (
          <p className="text-app-label text-lichen" data-testid="nc-terminal">
            NC {nc.etapa_nc === "encerrada" ? "encerrada" : "cancelada"}: sem novas alterações.
          </p>
        )}

        {editavel && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-data pt-4">
            <button type="button" className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pendente} data-testid="nc-btn-salvar"
              onClick={() => {
                const { motivo_retorno: _volta, ...semRetorno } = campos;
                void executar(() => salvar(nc.id, semRetorno), "ficar");
              }}>
              <SalvarIcon width={20} height={20} />
              Salvar
            </button>
            {destinoVolta && !voltando && (
              <button type="button" className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pendente} data-testid="nc-btn-voltar"
                onClick={() => setAlvo(destinoVolta)}>
                <VoltarIcon width={20} height={20} />
                Voltar para {ETAPA_NC_LABEL[destinoVolta]}
              </button>
            )}
            {voltando && destinoVolta && (
              <button type="button" className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap" disabled={pendente} data-testid="nc-btn-confirmar-voltar"
                onClick={() => irPara(destinoVolta)}>
                <ValidarIcon width={20} height={20} />
                Confirmar a volta para {ETAPA_NC_LABEL[destinoVolta]}
              </button>
            )}
            {proxima === "encerrada" && !voltando && podeGerir && pedidoEsperando && (
              <p className="w-full text-right text-app-label text-status-warn-text" data-testid="nc-encerrar-bloqueado">
                {ENCERRAR_COM_PEDIDO_NC}
              </p>
            )}
            {proxima === "encerrada" && !voltando && podeGerir && semResultado && (
              <p className="w-full text-right text-app-label text-status-warn-text" data-testid="nc-encerrar-repeticao">
                {fraseEncerrarComRepeticao(semResultado)}
              </p>
            )}
            {proxima && !voltando && (proxima !== "encerrada" || podeGerir) && (
              <button type="button" className="btn btn-fill btn-sm" disabled={pendente || (proxima === "encerrada" && (pedidoEsperando || semResultado !== null))} data-testid="nc-btn-avancar"
                onClick={() => irPara(proxima)}>
                {proxima === "encerrada" ? "Encerrar NC" : `Avançar para ${ETAPA_NC_LABEL[proxima]}`}
              </button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function Area({
  id,
  rotulo,
  valor,
  onChange,
  refs,
  cls,
  erro,
}: {
  id: string;
  rotulo: string;
  valor: string | null;
  onChange: (v: string | null) => void;
  refs: React.MutableRefObject<Record<string, HTMLElement | null>>;
  cls: (k: string) => string;
  erro: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={`nc-${id}`} className={labelCls}>{rotulo}</label>
      <textarea
        id={`nc-${id}`}
        rows={3}
        ref={(el) => { refs.current[id] = el; }}
        value={valor ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
        className={cls(id)}
        data-testid={`nc-input-${id}`}
      />
      {erro}
    </div>
  );
}
