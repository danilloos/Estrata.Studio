"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnularIcon } from "@/components/icons/acao";
import { ConfirmDialog } from "@/components/ui/Dialog";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { cancelarCargaAction } from "@/lib/pavimento/monitoracao/actions";

/** Uma carga já formatada pela página. */
export interface LinhaCarga {
  id: string;
  arquivo: string;
  /** "Planilha de IRI · km escrito em SNV · enviada em 16/03/2027" */
  detalhe: string;
  /** "Cancelada em 20/03/2027. Motivo: ..." ou `null` quando está em vigor. */
  cancelamento: string | null;
}

/**
 * Cargas da campanha. O botão de cancelar só existe quando a página confirma que a pessoa escreve na concessão
 * (`podeEscreverConcessao`, a função da action); o banco confere de novo.
 */
export function CargasLista({ cargas, podeCancelar }: { cargas: LinhaCarga[]; podeCancelar: boolean }) {
  const router = useRouter();
  const [alvo, setAlvo] = useState<LinhaCarga | null>(null);

  async function cancelar(motivo: string): Promise<string | null> {
    if (!alvo) return null;
    const fd = new FormData();
    fd.set("cargaId", alvo.id);
    fd.set("motivo", motivo);
    try {
      const r = await cancelarCargaAction(fd);
      if (!r.ok) return r.error;
    } catch {
      return "Sem conexão com o servidor. Confira a lista antes de tentar de novo.";
    }
    router.refresh();
    return null;
  }

  return (
    <>
      <ul className="divide-y divide-forest-ink/12 border-y border-data" data-testid="pavimento-cargas">
        {cargas.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <p className="break-words text-app-body font-semibold text-forest-ink">{c.arquivo}</p>
              <p className="text-app-label text-lichen">{c.detalhe}</p>
              {c.cancelamento && <p className="text-app-label text-status-block-text">{c.cancelamento}</p>}
            </div>
            <StatusBadge status={c.cancelamento ? "bloqueado" : "conforme"} label={c.cancelamento ? "Cancelada" : "Em vigor"} />
            {podeCancelar && !c.cancelamento && (
              <button
                type="button"
                onClick={() => setAlvo(c)}
                aria-label={`Cancelar carga ${c.arquivo}`}
                className="btn btn-outline btn-sm inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap"
              >
                <AnularIcon width={20} height={20} />
                Cancelar carga
              </button>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={alvo !== null}
        onOpenChange={(aberto) => {
          if (!aberto) setAlvo(null);
        }}
        titulo="Cancelar carga"
        descricao="As leituras desta carga deixam de valer nos resumos. A carga não é apagada: fica guardada com o motivo. Depois você pode enviar o arquivo corrigido."
        justificativaLabel="Motivo do cancelamento"
        confirmarLabel="Cancelar carga"
        cancelarLabel="Voltar"
        justificativaMax={500}
        onConfirmar={cancelar}
      />
    </>
  );
}
