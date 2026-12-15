"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { Modal } from "@/components/ui/Modal";
import {
  MentionTextarea,
  renderizarConteudoComMencoes,
} from "@/components/tarefa/MentionTextarea";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import type { MembroObraOption, TarefaDetalhe } from "@/lib/tarefa/schema";
import {
  TAREFA_STATUS_LABEL,
  TAREFA_STATUS_TO_BADGE,
  type TarefaStatus,
} from "@/lib/domain/tarefa";
import { montarLinhaDoTempo } from "@/lib/tarefa/timeline";
import { TarefaFormPanel } from "./TarefaFormPanel";
import { TarefaAnexos } from "./TarefaAnexos";
import type { OrigemPendenciaPrefill } from "./TarefaFormPanel";
export type { OrigemPendenciaPrefill };
import {
  comentarTarefaAction,
  createTarefaAction,
  criarSubtarefaAction,
  excluirSubtarefaAction,
  toggleSubtarefaAction,
  updateTarefaAction,
  type TarefaActionState,
} from "./actions";

/**
 * TarefaModal (rework 0043) — janela flutuante sobre o kanban:
 * form (criar/editar) + sub-tarefas com flag de avanço + chat com @menção.
 *
 * Modos: `criar` (null detalhe, com prefill de pendência opcional) ou
 * `editar` (detalhe carregado server-side). Padrão React 18 do repo:
 * handlers async manuais, sem useActionState.
 */

export interface TarefaModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  membros: MembroObraOption[];
  /** Detalhe da tarefa em edição (null = criação). */
  detalhe: TarefaDetalhe | null;
  /** Prefill de delegação de pendência (criação com origem). */
  origem?: OrigemPendenciaPrefill | null;
  /**
   * Recarrega o detalhe após ações internas (sub-tarefa/comentário) — o
   * detalhe é snapshot do client; router.refresh() sozinho não o atualiza
   * (achado do passe visual do rework).
   */
  recarregarDetalhe?: () => Promise<void>;
}

function formatarData(v: string | null | undefined): string {
  if (!v) return "—";
  try {
    return new Date(v.length === 10 ? v + "T00:00:00" : v).toLocaleDateString("pt-BR");
  } catch {
    return v;
  }
}

export function TarefaModal({
  open,
  onOpenChange,
  membros,
  detalhe,
  origem,
  recarregarDetalhe,
}: TarefaModalProps) {
  const router = useRouter();
  const podeEscrever = usePodeEscrever();
  const [aba, setAba] = useState<"dados" | "chat">("dados");
  const [erroAviso, setErroAviso] = useState<string | null>(null);

  // --- sub-tarefas ---
  const [novaSub, setNovaSub] = useState("");
  const [subPending, setSubPending] = useState(false);

  // --- chat ---
  const [rascunho, setRascunho] = useState("");
  const [chatPending, setChatPending] = useState(false);

  const tarefa = detalhe?.tarefa ?? null;
  const linhaDoTempo = montarLinhaDoTempo(detalhe?.timeline ?? []);
  const ehCriacao = !tarefa;

  function aoSalvar(id: string) {
    onOpenChange(false);
    router.refresh();
    void id;
  }

  async function addSubtarefa() {
    if (!tarefa || !novaSub.trim()) return;
    setSubPending(true);
    try {
      const r = await criarSubtarefaAction(tarefa.id, novaSub);
      if (!r?.ok) setErroAviso(r?.error ?? "Falha ao adicionar sub-tarefa.");
      else {
        setNovaSub("");
        if (recarregarDetalhe) await recarregarDetalhe();
        router.refresh();
      }
    } finally {
      setSubPending(false);
    }
  }

  async function toggleSub(id: string, concluida: boolean) {
    const r = await toggleSubtarefaAction(id, concluida);
    if (!r?.ok) setErroAviso(r?.error ?? "Falha ao atualizar sub-tarefa.");
    else {
      if (recarregarDetalhe) await recarregarDetalhe();
      router.refresh();
    }
  }

  async function excluirSub(id: string) {
    const r = await excluirSubtarefaAction(id);
    if (!r?.ok) setErroAviso(r?.error ?? "Falha ao excluir sub-tarefa.");
    else {
      if (recarregarDetalhe) await recarregarDetalhe();
      router.refresh();
    }
  }

  async function enviarComentario() {
    if (!tarefa || !rascunho.trim()) return;
    setChatPending(true);
    try {
      const r = await comentarTarefaAction(tarefa.id, rascunho);
      if (!r?.ok) setErroAviso(r?.error ?? "Falha ao enviar comentário.");
      else {
        setRascunho("");
        if (recarregarDetalhe) await recarregarDetalhe();
        router.refresh();
      }
    } finally {
      setChatPending(false);
    }
  }

  const statusBadge = tarefa
    ? TAREFA_STATUS_TO_BADGE[tarefa.status as TarefaStatus] ?? null
    : null;

  const concluidaPorNome = tarefa?.concluida_por
    ? membros.find((m) => m.user_id === tarefa.concluida_por)?.nome ?? null
    : null;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      titulo={ehCriacao ? "Nova tarefa" : (tarefa?.titulo ?? "Tarefa")}
      descricao={
        ehCriacao
          ? "Título, descrição, datas planejadas, responsáveis e sub-tarefas."
          : [
              tarefa ? TAREFA_STATUS_LABEL[tarefa.status as TarefaStatus] : "",
              tarefa?.data_inicio_planejada || tarefa?.data_fim_planejada
                ? `${formatarData(tarefa.data_inicio_planejada)} → ${formatarData(tarefa.data_fim_planejada)}`
                : "",
            ]
              .filter(Boolean)
              .join(" · ")
      }
      maxW="3xl"
    >
      {erroAviso && (
        <p
          role="alert"
          data-testid="tarefa-modal-erro"
          className="mb-3 rounded border border-status-warn-dot bg-status-warn-bg p-2 text-app-label text-status-warn-text"
        >
          {erroAviso}
        </p>
      )}

      {!ehCriacao && (
        <div
          className="mb-3 flex items-center justify-between gap-2"
          data-testid="tarefa-modal-meta"
        >
          <div className="flex items-center gap-2">
            {statusBadge && (
              <StatusBadge status={statusBadge} />
            )}
            {tarefa?.concluida_por && (
              <span className="text-app-label text-lichen">
                Concluída por <strong className="text-forest-ink">{concluidaPorNome ?? "usuário"}</strong>{" "}
                em {formatarData(tarefa.data_conclusao)}
              </span>
            )}
          </div>
          <div
            className="flex overflow-hidden rounded-input border border-data"
            role="tablist"
            aria-label="Seções da tarefa"
          >
            {(["dados", "chat"] as const).map((a) => (
              <button
                key={a}
                type="button"
                role="tab"
                aria-selected={aba === a}
                onClick={() => setAba(a)}
                className={clsx(
                  "px-3 py-1.5 text-app-label font-medium",
                  aba === a
                    ? "bg-forest-ink text-parchment"
                    : "bg-paper text-forest-ink hover:bg-parchment"
                )}
                data-testid={`tarefa-modal-aba-${a}`}
              >
                {a === "dados" ? "Dados e sub-tarefas" : `Chat (${detalhe?.comentarios.length ?? 0})`}
              </button>
            ))}
          </div>
        </div>
      )}

      {ehCriacao || aba === "dados" ? (
        <div className="space-y-6" data-testid="tarefa-modal-dados">
          {!podeEscrever && tarefa?.descricao && (
            <p className="whitespace-pre-wrap text-app-body text-forest-ink" data-testid="tarefa-modal-descricao">
              {tarefa.descricao}
            </p>
          )}
          {podeEscrever && (
          <TarefaFormPanel
            action={ehCriacao ? createTarefaAction : updateTarefaAction}
            membros={membros}
            ehNc={(ehCriacao ? origem?.origem_tipo : tarefa?.origem_tipo) === "nc"}
            origem={ehCriacao ? origem : null}
            tarefaId={ehCriacao ? undefined : (tarefa?.id ?? undefined)}
            tarefaInicial={
              ehCriacao
                ? undefined
                : {
                    titulo: tarefa?.titulo ?? "",
                    descricao: tarefa?.descricao ?? "",
                    prioridade: (tarefa?.prioridade as TarefaFormPrioridade) ?? "media",
                    data_inicio_planejada: tarefa?.data_inicio_planejada ?? "",
                    data_fim_planejada: tarefa?.data_fim_planejada ?? "",
                  }
            }
            chipsIniciais={
              ehCriacao
                ? undefined
                : {
                    responsaveis:
                      detalhe?.atribuicoes
                        .filter((a) => a.papel === "responsavel" && !a.removido_em)
                        .map((a) => a.user_id) ?? [],
                    apoios:
                      detalhe?.atribuicoes
                        .filter((a) => a.papel === "apoio" && !a.removido_em)
                        .map((a) => a.user_id) ?? [],
                  }
            }
            submitLabel={ehCriacao ? "Criar tarefa" : "Salvar alterações"}
            onSucesso={aoSalvar}
          />
          )}

          {!ehCriacao && (
            <section
              aria-label="Sub-tarefas"
              data-testid="tarefa-modal-subtarefas"
              className="rounded-input border border-data bg-parchment p-4"
            >
              <h3 className="font-display text-app-body text-forest-ink mb-3">
                Sub-tarefas{" "}
                <span className="text-lichen font-sans text-app-label">
                  ({detalhe?.subtarefas.length ?? 0})
                </span>
              </h3>
              {(detalhe?.subtarefas.length ?? 0) > 0 && (
                <ul className="mb-3 divide-y divide-parchment data-border rounded-input bg-paper">
                  {detalhe?.subtarefas.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 px-3 py-2">
                      {podeEscrever && (
                      <input
                        type="checkbox"
                        checked={s.concluida}
                        onChange={(e) => void toggleSub(s.id, e.target.checked)}
                        aria-label={`Concluir sub-tarefa: ${s.titulo}`}
                        data-testid={`subtarefa-check-${s.ordem}`}
                        className="h-4 w-4 accent-[rgb(var(--forest-ink))]"
                      />
                      )}
                      <span
                        className={clsx(
                          "flex-1 text-app-body",
                          s.concluida ? "text-mist line-through" : "text-forest-ink"
                        )}
                      >
                        {s.titulo}
                      </span>
                      {podeEscrever && (
                      <button
                        type="button"
                        onClick={() => void excluirSub(s.id)}
                        className="text-app-label text-status-block-text hover:underline"
                        aria-label={`Excluir sub-tarefa: ${s.titulo}`}
                        data-testid={`subtarefa-excluir-${s.ordem}`}
                      >
                        excluir
                      </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {podeEscrever && (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={novaSub}
                  onChange={(e) => setNovaSub(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void addSubtarefa();
                    }
                  }}
                  placeholder="Nova sub-tarefa…"
                  aria-label="Nova sub-tarefa"
                  className="flex-1 rounded-input border border-data bg-paper px-3 py-2 text-app-body text-forest-ink"
                  data-testid="subtarefa-nova"
                />
                <button
                  type="button"
                  onClick={() => void addSubtarefa()}
                  disabled={subPending || !novaSub.trim()}
                  className="btn btn-outline btn-sm disabled:opacity-50"
                  data-testid="subtarefa-btn-add"
                >
                  {subPending ? "…" : "Adicionar"}
                </button>
              </div>
              )}
            </section>
          )}

          {tarefa && (
            <section
              aria-label="Linha do tempo"
              data-testid="tarefa-timeline"
              className="rounded-input border border-data bg-parchment p-4"
            >
              <h3 className="font-display text-app-body text-forest-ink mb-3">Linha do tempo</h3>
              {linhaDoTempo.length === 0 ? (
                <p className="text-app-label text-lichen">
                  Sem histórico disponível para o seu perfil.
                </p>
              ) : (
                <ol className="space-y-2">
                  {linhaDoTempo.map((l, i) => (
                    <li key={i} data-testid="tarefa-timeline-item" className="text-app-body text-forest-ink">
                      <span className="font-mono text-app-label tnum text-lichen">{l.quando}</span>{" "}
                      <span className="font-semibold">{l.autor}</span>: {l.texto}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}

          {tarefa && (
            <TarefaAnexos
              tarefaId={tarefa.id}
              anexos={detalhe?.anexos ?? []}
              onMudou={async () => {
                if (recarregarDetalhe) await recarregarDetalhe();
                router.refresh();
              }}
            />
          )}
        </div>
      ) : (
        <section
          aria-label="Chat da tarefa"
          data-testid="tarefa-modal-chat"
          className="space-y-3"
        >
          {(detalhe?.comentarios.length ?? 0) === 0 && (
            <p className="text-app-label text-lichen" data-testid="chat-vazio">
              Nenhum comentário ainda — inicie a conversa. Use @ para mencionar
              membros da obra (eles recebem e-mail).
            </p>
          )}
          <ul className="space-y-2">
            {detalhe?.comentarios.map((c) => (
              <li
                key={c.id}
                className="rounded-input border border-data bg-parchment px-3 py-2"
                data-testid={`chat-comentario-${c.id.slice(0, 8)}`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-app-label font-semibold text-forest-ink">
                    {c.autor_nome ?? c.autor_email ?? "Usuário"}
                  </span>
                  <span className="text-app-label text-mist">
                    {new Date(c.criado_em).toLocaleString("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-app-body text-forest-ink">
                  {renderizarConteudoComMencoes(c.conteudo, membros).map((p, i) =>
                    p.mencao ? (
                      <strong key={i} className="font-semibold text-accent-700">
                        {p.texto}
                      </strong>
                    ) : (
                      <span key={i}>{p.texto}</span>
                    )
                  )}
                </p>
              </li>
            ))}
          </ul>
          {podeEscrever && (
          <div className="pt-1">
            <MentionTextarea
              value={rascunho}
              onChange={setRascunho}
              membros={membros}
              dataTestId="chat-textarea"
            />
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={() => void enviarComentario()}
                disabled={chatPending || !rascunho.trim()}
                className="btn btn-fill btn-sm disabled:opacity-50"
                data-testid="chat-btn-enviar"
              >
                {chatPending ? "Enviando…" : "Comentar"}
              </button>
            </div>
          </div>
          )}
        </section>
      )}
    </Modal>
  );
}

type TarefaFormPrioridade = "baixa" | "media" | "alta" | "urgente";

export type { TarefaActionState };
