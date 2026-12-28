"use client";

import { useRef, useState } from "react";
import { formatBytes, formatDate } from "@/lib/domain/format";
import { usePodeEscrever } from "@/lib/hooks/usePodeEscrever";
import { avisarSeSessaoExpirada } from "@/lib/session-timeout";
import type { TarefaAnexoRow } from "@/lib/tarefa/schema";
import { anexarArquivoTarefaAction, excluirAnexoTarefaAction } from "@/lib/tarefa/actions";

const ACEITOS = ".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx";

export interface TarefaAnexosProps {
  tarefaId: string;
  anexos: TarefaAnexoRow[];
  /** Recarrega o detalhe depois de anexar/excluir (o detalhe é snapshot do client). */
  onMudou: () => Promise<void>;
  /** Mostra sem enviar nem excluir (NC encerrada ou cancelada). */
  somenteLeitura?: boolean;
}

/** Seção "Anexos" da tarefa e da NC (T-172 f2). */
export function TarefaAnexos({ tarefaId, anexos, onMudou, somenteLeitura = false }: TarefaAnexosProps) {
  const podeEscrever = usePodeEscrever() && !somenteLeitura;
  const inputRef = useRef<HTMLInputElement>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [confirmandoId, setConfirmandoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  async function enviar() {
    if (!arquivo) return;
    setEnviando(true);
    setErro(null);
    try {
      const fd = new FormData();
      fd.set("tarefa_id", tarefaId);
      fd.set("arquivo", arquivo);
      const r = await anexarArquivoTarefaAction(fd);
      if (!r?.ok) {
        setErro(r?.error ?? "Falha ao anexar o arquivo.");
        return;
      }
      setArquivo(null);
      if (inputRef.current) inputRef.current.value = "";
      await onMudou();
    } catch (err) {
      if (!avisarSeSessaoExpirada(err)) setErro("Falha de rede ao anexar o arquivo.");
    } finally {
      setEnviando(false);
    }
  }

  async function excluir(id: string) {
    setErro(null);
    const r = await excluirAnexoTarefaAction(id);
    setConfirmandoId(null);
    if (!r?.ok) {
      setErro(r?.error ?? "Falha ao excluir o anexo.");
      return;
    }
    await onMudou();
  }

  return (
    <section
      aria-label="Anexos"
      data-testid="tarefa-modal-anexos"
      className="rounded-input border border-data bg-parchment p-4"
    >
      <h3 className="font-display text-app-body text-forest-ink mb-3">
        Anexos{" "}
        <span className="text-lichen font-sans text-app-label">({anexos.length})</span>
      </h3>

      {erro && (
        <p role="alert" className="mb-3 text-app-label text-status-block-text">
          {erro}
        </p>
      )}

      {anexos.length > 0 && (
        <ul className="mb-3 divide-y divide-parchment rounded-input bg-paper">
          {anexos.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-3 px-3 py-2">
              <a
                href={a.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 truncate text-app-body text-forest-ink underline"
                data-testid={`anexo-link-${a.id}`}
              >
                {a.nome_arquivo ?? "arquivo"}
              </a>
              <span className="text-app-label text-lichen">
                {formatBytes(a.tamanho_bytes)} · {formatDate(a.criado_em)}
              </span>
              {podeEscrever && a.pode_excluir &&
                (confirmandoId === a.id ? (
                  <span className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void excluir(a.id)}
                      className="text-app-label font-semibold text-status-block-text hover:underline"
                      data-testid={`anexo-confirmar-${a.id}`}
                    >
                      confirmar exclusão
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmandoId(null)}
                      className="text-app-label text-lichen hover:underline"
                    >
                      cancelar
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmandoId(a.id)}
                    aria-label={`Excluir anexo: ${a.nome_arquivo ?? "arquivo"}`}
                    className="text-app-label text-status-block-text hover:underline"
                    data-testid={`anexo-excluir-${a.id}`}
                  >
                    excluir
                  </button>
                ))}
            </li>
          ))}
        </ul>
      )}

      {podeEscrever && (
      <>
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept={ACEITOS}
          aria-label="Escolher arquivo para anexar"
          onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
          className="flex-1 text-app-label text-forest-ink"
          data-testid="anexo-input"
        />
        <button
          type="button"
          onClick={() => void enviar()}
          disabled={!arquivo || enviando}
          className="btn btn-outline btn-sm disabled:opacity-50"
          data-testid="anexo-btn-enviar"
        >
          {enviando ? "Enviando…" : "Anexar"}
        </button>
      </div>
      <p className="mt-2 text-app-label text-lichen">PDF, imagem, DOCX ou XLSX — até 10 MB.</p>
      </>
      )}
    </section>
  );
}
