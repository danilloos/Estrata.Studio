"use client";

import { useState } from "react";
import { FUSO_PADRAO, formatTimestamp } from "@/lib/domain/format";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import { comentarTarefaAction } from "@/lib/tarefa/actions";
import type { MembroObraOption, TarefaComentarioRow } from "@/lib/tarefa/schema";
import { MentionTextarea, renderizarConteudoComMencoes } from "./MentionTextarea";

export interface TarefaConversaProps {
  tarefaId: string;
  comentarios: TarefaComentarioRow[];
  /** Quem pode ser mencionado com @. */
  membros: MembroObraOption[];
  /** Recarrega a conversa depois de comentar (a lista é um retrato no navegador). */
  onMudou: () => Promise<void>;
  /** Mostra sem o campo de escrita (NC encerrada ou cancelada). */
  somenteLeitura?: boolean;
}

/** Comentários com @menção, da tarefa e da NC. */
export function TarefaConversa({ tarefaId, comentarios, membros, onMudou, somenteLeitura = false }: TarefaConversaProps) {
  const escreve = usePodeEscrever() && !somenteLeitura;
  const [rascunho, setRascunho] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar() {
    if (!rascunho.trim()) return;
    setEnviando(true);
    setErro(null);
    try {
      const r = await comentarTarefaAction(tarefaId, rascunho);
      if (!r?.ok) {
        setErro(r?.error ?? "Falha ao enviar comentário.");
        return;
      }
      setRascunho("");
      await onMudou();
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede ao enviar o comentário. O texto continua no campo.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="space-y-3">
      {comentarios.length === 0 && (
        <p className="text-app-label text-lichen" data-testid="chat-vazio">
          Nenhum comentário ainda.{escreve ? " Escreva @ e o nome para avisar alguém da obra por e-mail." : ""}
        </p>
      )}
      {comentarios.length > 0 && (
        <ul className="space-y-2">
          {comentarios.map((c) => (
            <li
              key={c.id}
              className="rounded-input border border-data bg-parchment px-3 py-2"
              data-testid={`chat-comentario-${c.id.slice(0, 8)}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-app-label font-semibold text-forest-ink">{c.autor_nome ?? c.autor_email ?? "Usuário"}</span>
                <span className="text-app-label text-mist">{formatTimestamp(c.criado_em, FUSO_PADRAO)}</span>
              </div>
              <p className="mt-1 whitespace-pre-wrap break-words text-app-body text-forest-ink">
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
      )}
      {erro && (
        <p role="alert" className="text-app-label text-status-block-text">
          {erro}
        </p>
      )}
      {escreve && (
        <div>
          <MentionTextarea value={rascunho} onChange={setRascunho} membros={membros} ariaLabel="Comentário" dataTestId="chat-textarea" />
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={() => void enviar()}
              disabled={enviando || !rascunho.trim()}
              className="btn btn-outline btn-sm disabled:opacity-50"
              data-testid="chat-btn-enviar"
            >
              {enviando ? "Enviando…" : "Comentar"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
