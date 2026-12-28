"use client";

import { Fragment, startTransition, useEffect, useOptimistic, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DropAnimation,
} from "@dnd-kit/core";
import clsx from "clsx";
import { SetaIcon } from "@/components/icons/sinais";
import { useMovimento } from "@/components/shell/movimento";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { hojeLocal } from "@/lib/domain/format";
import type { ContagemConversaNc, NcCard } from "@/lib/tarefa/nc/queries";
import type { OcorrenciasResultado } from "@/lib/tarefa/nc/ocorrencias";
import {
  contarIndicadores,
  destinoDoArraste,
  filtrarNcs,
  montarRaias,
  ncEmTratamento,
  prazoEmPalavras,
  type AgrupamentoNc,
  type IndicadorNc,
} from "@/lib/tarefa/nc/quadro";
import { ETAPAS_NC_ATIVAS, isEtapaNc, validarMovimentoNc, type EtapaNc } from "@/lib/tarefa/nc/status";
import { ENCERRAR_COM_PEDIDO_NC, type PedidoCancelamentoNc } from "@/lib/tarefa/nc/cancelamento";
import { avisoContestacao, type ContestacaoNc, type LinhaDoTempoResultado } from "@/lib/tarefa/nc/contestacao";
import { fraseEncerrarComRepeticao, repeticaoEmAberto, type RepeticaoNc } from "@/lib/ficha/repeticao";
import { NcPanel, type NcCampos } from "./NcPanel";
import type { NcCancelamentoProps } from "./NcCancelamento";
import type { NcContestacaoProps } from "./NcContestacao";
import type { ConversaNcResultado, NcActionState } from "./actions";
import {
  animacaoDeQueda,
  avisosDoArraste,
  colisaoDoQuadro,
  criarVelocimetro,
  INSTRUCOES_DO_ARRASTE,
  irParaColunaVizinha,
} from "./arraste";
import { NcCartao, NcCartaoConteudo } from "./NcCartao";
import { LugarDoCartao, NcCabecalho, NcCelula } from "./NcColuna";
import { NcFiltros } from "./NcFiltros";

/**
 * Quadro de NC (T-218 f1): 6 colunas fixas + "Cancelada" sob filtro (D27), com indicadores, busca e raias
 * (DECISÃO-463). Arrastar muda a etapa; se a etapa pede um campo que falta, abre o painel no campo (D31). No
 * celular a rolagem lateral e os botões do painel bastam; o arraste só começa com toque longo, para não brigar
 * com a rolagem (P10).
 *
 * Não reaproveita `TarefasKanban`: aquele ordena por `posicao` dentro de
 * colunas de `status`; aqui a coluna é `etapa_nc` e a ordem é por abertura.
 */

type Campos = NcCampos;

const CHAVE_RECOLHIDAS = "nc-colunas-recolhidas";

function lerRecolhidas(): Set<EtapaNc> {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(CHAVE_RECOLHIDAS) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter(isEtapaNc) : []);
  } catch {
    return new Set();
  }
}

export interface NcBoardProps {
  ncs: NcCard[];
  mostrarCanceladas: boolean;
  /** Obras onde o usuário é gestor/admin (encerrar e cancelar). */
  obrasGestor: string[];
  /** NCs que o usuário pode mover (`podeMoverNc`, calculado no servidor). */
  idsMovivel: string[];
  ncInicialId: string | null;
  mover: (tarefaId: string, de: EtapaNc, para: EtapaNc, campos: Campos) => Promise<NcActionState>;
  salvar: (tarefaId: string, campos: Campos) => Promise<NcActionState>;
  /** Ocorrências da NC no painel (DECISÃO-82). */
  ocorrencias?: (tarefaId: string) => Promise<OcorrenciasResultado>;
  /** 0242: contestação e pedido de reabertura. Não depende de poder escrever na obra: quem contesta é o leitor. */
  contestacao?: {
    userId: string;
    /** Por NC, do pedido mais novo para o mais antigo. */
    itens: Record<string, ContestacaoNc[]>;
    /** Obras em que a pessoa contesta. */
    obras: string[];
  } & Pick<NcContestacaoProps, "contestar" | "responder">;
  linhaDoTempo?: (tarefaId: string) => Promise<LinhaDoTempoResultado>;
  /** 0241: ensaios repetidos por NC, e a ação que abre a ficha nova. */
  repeticoes?: Record<string, RepeticaoNc[]>;
  repetir?: (tarefaId: string) => Promise<NcActionState>;
  /** Comentários e anexos: a contagem de cada cartão e a leitura ao abrir o painel. */
  conversas?: Record<string, ContagemConversaNc>;
  conversa?: (tarefaId: string) => Promise<ConversaNcResultado>;
  /** Agrupamento que veio no endereço (`?raia=`). */
  agrupamentoInicial?: AgrupamentoNc;
  /** 0230: cancelamento com segunda pessoa e troca de responsável. Sem isto o quadro funciona como antes, sem cancelar. */
  cancelamento?: {
    userId: string;
    /** Por NC: pedido esperando e último recusado. */
    pedidos: Record<string, { pendente: PedidoCancelamentoNc | null; ultimaRecusa: PedidoCancelamentoNc | null }>;
    /** Por NC com pedido esperando: quantas pessoas, além de quem pediu, podem conferir (`null` = não se sabe). */
    outrosDecisores: Record<string, number | null>;
    /** Por obra: membros a quem a NC pode ser passada. */
    membrosPorObra: Record<string, { user_id: string; nome: string }[]>;
    pedir: NcCancelamentoAcoes["pedir"];
    decidir: NcCancelamentoAcoes["decidir"];
    retirar: NcCancelamentoAcoes["retirar"];
    transferir: (tarefaId: string, novoUserId: string) => Promise<NcActionState>;
  };
}

type NcCancelamentoAcoes = Pick<NcCancelamentoProps, "pedir" | "decidir" | "retirar">;

export function NcBoard({ ncs, mostrarCanceladas, obrasGestor, idsMovivel, ncInicialId, mover, salvar, ocorrencias, contestacao, linhaDoTempo, repeticoes, repetir, cancelamento, conversas, conversa, agrupamentoInicial = "nenhum" }: NcBoardProps) {
  const router = useRouter();
  const podeEscrever = usePodeEscrever();
  const [erro, setErro] = useState<string | null>(null);
  const [aberta, setAberta] = useState<{ id: string; alvo: EtapaNc | null; foco: string | null } | null>(
    ncInicialId ? { id: ncInicialId, alvo: null, foco: null } : null
  );

  const colunas: EtapaNc[] = mostrarCanceladas ? [...ETAPAS_NC_ATIVAS, "cancelada"] : [...ETAPAS_NC_ATIVAS];
  const movivel = new Set(idsMovivel);
  const emConferencia = new Set(
    Object.entries(cancelamento?.pedidos ?? {})
      .filter(([, p]) => p.pendente !== null)
      .map(([id]) => id)
  );

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: irParaColunaVizinha,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space"] },
    })
  );

  // O cartão muda de coluna na hora; se o servidor recusar, a lista verdadeira volta sozinha.
  const [lista, moverNaTela] = useOptimistic(ncs, (atual, m: { id: string; para: EtapaNc }) =>
    atual.map((n) => (n.id === m.id ? { ...n, etapa_nc: m.para } : n))
  );

  const hoje = hojeLocal();
  const userId = cancelamento?.userId ?? null;
  const [indicador, setIndicador] = useState<IndicadorNc | null>(null);
  const [texto, setTexto] = useState("");
  const [agrupamento, setAgrupamento] = useState(agrupamentoInicial);
  const [raiasFechadas, setRaiasFechadas] = useState<ReadonlySet<string>>(new Set());
  const [recolhidas, setRecolhidas] = useState<ReadonlySet<EtapaNc>>(new Set());
  // Depois de montar: o servidor não conhece a escolha guardada neste navegador.
  useEffect(() => setRecolhidas(lerRecolhidas()), []);

  const visiveis = filtrarNcs(lista, { hoje, userId, indicador, texto });
  const filtrado = indicador !== null || texto.trim() !== "";
  const raias = montarRaias(visiveis, agrupamento);
  const comRaias = agrupamento !== "nenhum";

  const { reduzido } = useMovimento();
  const velocimetro = useRef(criarVelocimetro());
  const [arrastandoId, setArrastandoId] = useState<string | null>(null);
  const [queda, setQueda] = useState<DropAnimation | null>(null);
  const arrastando = lista.find((n) => n.id === arrastandoId) ?? null;
  const avisoDe = (id: string) => avisoContestacao(contestacao?.itens[id] ?? [], hoje);
  const nomeDaNc = (id: string) => {
    const n = lista.find((x) => x.id === id);
    return n?.numero ?? n?.titulo ?? "Não conformidade";
  };

  function alternarColuna(etapa: EtapaNc) {
    const nova = new Set(recolhidas);
    if (!nova.delete(etapa)) nova.add(etapa);
    setRecolhidas(nova);
    try {
      window.localStorage.setItem(CHAVE_RECOLHIDAS, JSON.stringify([...nova]));
    } catch {
      // Navegador sem armazenamento: a escolha vale só até recarregar.
    }
  }

  function alternarRaia(chave: string) {
    const nova = new Set(raiasFechadas);
    if (!nova.delete(chave)) nova.add(chave);
    setRaiasFechadas(nova);
  }

  function agrupar(por: AgrupamentoNc) {
    setAgrupamento(por);
    setRaiasFechadas(new Set());
    const q = new URLSearchParams(window.location.search);
    if (por === "nenhum") q.delete("raia");
    else q.set("raia", por);
    router.replace(`/nc${q.size > 0 ? `?${q}` : ""}`, { scroll: false });
  }

  function pousar() {
    setQueda(animacaoDeQueda(reduzido, velocimetro.current.aoSoltar()));
    setArrastandoId(null);
  }

  function aoSoltar(ev: DragEndEvent) {
    pousar();
    const nc = lista.find((n) => n.id === ev.active.id);
    const para = ev.over ? destinoDoArraste(String(ev.over.id)) : null;
    if (!nc || !para || para === nc.etapa_nc) return;
    setErro(null);
    if (para === "encerrada" && emConferencia.has(nc.id)) {
      setErro(ENCERRAR_COM_PEDIDO_NC);
      return;
    }
    const semResultado = para === "encerrada" ? repeticaoEmAberto(repeticoes?.[nc.id] ?? []) : null;
    if (semResultado) {
      setErro(fraseEncerrarComRepeticao(semResultado));
      return;
    }

    const v = validarMovimentoNc(nc.etapa_nc, para, nc);
    if (!v.ok) {
      if (v.campo === "etapa") {
        setErro(v.error);
      } else {
        setAberta({ id: nc.id, alvo: para, foco: v.campo });
      }
      return;
    }
    startTransition(async () => {
      moverNaTela({ id: nc.id, para });
      try {
        const r = await mover(nc.id, nc.etapa_nc, para, {
          disposicao: nc.disposicao,
          disposicao_justificativa: nc.disposicao_justificativa,
          causa_raiz: nc.causa_raiz,
          acao_corretiva: nc.acao_corretiva,
          evidencia_eficacia: nc.evidencia_eficacia,
          motivo_cancelamento: nc.motivo_cancelamento,
        });
        if (!r?.ok) setErro(r?.error ?? "Não foi possível mover a NC.");
      } catch (err) {
        if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede ao mover a NC.");
      }
      router.refresh();
    });
  }

  const abertaNc = aberta ? lista.find((n) => n.id === aberta.id) ?? null : null;
  const fechar = () => {
    setAberta(null);
    router.refresh();
  };

  const cabecalho = (e: EtapaNc) => {
    const daEtapa = visiveis.filter((n) => n.etapa_nc === e);
    return (
      <NcCabecalho
        etapa={e}
        total={daEtapa.length}
        vencidas={daEtapa.filter((n) => prazoEmPalavras(n, hoje)?.situacao === "vencido").length}
        recolhida={recolhidas.has(e)}
        onAlternar={alternarColuna}
      />
    );
  };

  return (
    <div data-testid="nc-board">
      {erro && (
        <p role="alert" data-testid="nc-erro" className="text-app-label text-status-block-text mb-3 p-2 bg-status-block-bg rounded">
          {erro}
        </p>
      )}
      <NcFiltros
        contagem={contarIndicadores(lista, { hoje, userId })}
        mostrarComigo={userId !== null}
        indicador={indicador}
        onIndicador={setIndicador}
        texto={texto}
        onTexto={setTexto}
        agrupamento={agrupamento}
        onAgrupamento={agrupar}
      />

      <DndContext
        sensors={sensors}
        collisionDetection={colisaoDoQuadro}
        accessibility={{ announcements: avisosDoArraste(nomeDaNc), screenReaderInstructions: INSTRUCOES_DO_ARRASTE }}
        onDragStart={(e) => setArrastandoId(String(e.active.id))}
        onDragMove={(e) => velocimetro.current.anotar(e.delta.x, e.delta.y)}
        onDragCancel={pousar}
        onDragEnd={aoSoltar}
      >
        <div
          className={clsx("nc-quadro", arrastando && "nc-quadro-arrastando")}
          style={{ gridTemplateColumns: colunas.map((e) => (recolhidas.has(e) ? "48px" : "minmax(var(--nc-coluna), 1fr)")).join(" ") }}
        >
          {comRaias && colunas.map((e) => <div key={e}>{cabecalho(e)}</div>)}
          {raias.map((r) => {
            const fechada = raiasFechadas.has(r.chave);
            return (
              <Fragment key={r.chave}>
                {comRaias && (
                  <h2 className="col-span-full pt-2">
                    <button
                      type="button"
                      aria-expanded={!fechada}
                      onClick={() => alternarRaia(r.chave)}
                      className="sticky left-0 inline-flex min-h-11 items-center gap-2 rounded-[10px] px-2 text-app-body font-bold text-forest-ink hover:bg-forest-ink/5"
                    >
                      <SetaIcon para={fechada ? "direita" : "baixo"} className="text-lichen" />
                      {r.titulo}
                      <span className="tnum font-semibold text-lichen">{r.ncs.length}</span>
                    </button>
                  </h2>
                )}
                {!fechada &&
                  colunas.map((e) => {
                    const cartoes = r.ncs.filter((n) => n.etapa_nc === e);
                    return (
                      <NcCelula
                        key={e}
                        etapa={e}
                        raia={r.chave}
                        recebe={!arrastando || r.ncs.some((n) => n.id === arrastando.id)}
                        recolhida={recolhidas.has(e)}
                        total={cartoes.length}
                        filtrado={filtrado}
                        cabecalho={comRaias ? undefined : cabecalho(e)}
                      >
                        {cartoes.map((n) => (
                          <LugarDoCartao key={n.id}>
                            <NcCartao
                              nc={n}
                              hoje={hoje}
                              emConferencia={emConferencia.has(n.id)}
                              contestacao={avisoDe(n.id)}
                              conversa={conversas?.[n.id]}
                              arrastavel={podeEscrever && movivel.has(n.id) && ncEmTratamento(n)}
                              onAbrir={(id) => setAberta({ id, alvo: null, foco: null })}
                            />
                          </LugarDoCartao>
                        ))}
                      </NcCelula>
                    );
                  })}
              </Fragment>
            );
          })}
        </div>
        <DragOverlay dropAnimation={queda}>
          {arrastando && (
            <div className="nc-cartao nc-cartao-na-mao">
              <NcCartaoConteudo
                nc={arrastando}
                hoje={hoje}
                emConferencia={emConferencia.has(arrastando.id)}
                contestacao={avisoDe(arrastando.id)}
                conversa={conversas?.[arrastando.id]}
              />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {raias.length === 0 && (
        <p className="py-6 text-app-body text-lichen">{filtrado ? "Nenhuma não conformidade com este filtro." : "Nenhuma não conformidade aqui."}</p>
      )}

      {abertaNc && (
        <NcPanel
          key={`${abertaNc.id}-${abertaNc.etapa_nc}-${aberta?.alvo ?? ""}`}
          nc={abertaNc}
          alvoInicial={aberta?.alvo ?? null}
          focoInicial={aberta?.foco ?? null}
          podeMover={podeEscrever && movivel.has(abertaNc.id)}
          podeGerir={podeEscrever && obrasGestor.includes(abertaNc.obra_id)}
          onFechar={fechar}
          mover={mover}
          salvar={salvar}
          carregarOcorrencias={ocorrencias}
          carregarLinhaDoTempo={linhaDoTempo}
          contestacao={
            contestacao && {
              userId: contestacao.userId,
              hoje,
              itens: contestacao.itens[abertaNc.id] ?? [],
              podeContestar: contestacao.obras.includes(abertaNc.obra_id),
              contestar: contestacao.contestar,
              responder: contestacao.responder,
            }
          }
          repeticoes={repeticoes?.[abertaNc.id]}
          repetir={repetir}
          onAtualizar={() => router.refresh()}
          carregarConversa={conversa}
          cancelamento={
            cancelamento
              ? {
                  userId: cancelamento.userId,
                  pedido: cancelamento.pedidos[abertaNc.id]?.pendente ?? null,
                  ultimaRecusa: cancelamento.pedidos[abertaNc.id]?.ultimaRecusa ?? null,
                  outrosDecisores: cancelamento.outrosDecisores[abertaNc.id] ?? null,
                  candidatasDuplicada: ncs
                    .filter((n) => n.obra_id === abertaNc.obra_id && n.id !== abertaNc.id && n.etapa_nc !== "cancelada")
                    .map((n) => ({ id: n.id, numero: n.numero, titulo: n.titulo })),
                  pedir: cancelamento.pedir,
                  decidir: cancelamento.decidir,
                  retirar: cancelamento.retirar,
                }
              : undefined
          }
          transferir={
            cancelamento
              ? { membros: cancelamento.membrosPorObra[abertaNc.obra_id] ?? [], acao: cancelamento.transferir }
              : undefined
          }
        />
      )}
    </div>
  );
}
