"use client";

import { useCallback, useEffect, useState } from "react";
import { TarefaAnexos } from "@/components/tarefa/TarefaAnexos";
import { TarefaConversa } from "@/components/tarefa/TarefaConversa";
import type { NcCard } from "@/lib/tarefa/nc/queries";
import { ncEmTratamento } from "@/lib/tarefa/nc/quadro";
import type { ConversaNcResultado } from "./actions";

/** Comentários e anexos da NC. Encerrada ou cancelada, a conversa fica só para leitura. */
export function NcConversa({
  nc,
  carregar,
  onMudou,
}: {
  nc: NcCard;
  carregar: (tarefaId: string) => Promise<ConversaNcResultado>;
  /** Atualiza a contagem do cartão. */
  onMudou: () => void;
}) {
  const [conversa, setConversa] = useState<ConversaNcResultado | null>(null);
  const ler = useCallback(
    () => carregar(nc.id).catch((): ConversaNcResultado => ({ ok: false })),
    [carregar, nc.id]
  );
  useEffect(() => {
    let vivo = true;
    void ler().then((r) => vivo && setConversa(r));
    return () => {
      vivo = false;
    };
  }, [ler]);

  const recarregar = async () => {
    setConversa(await ler());
    onMudou();
  };
  const somenteLeitura = !ncEmTratamento(nc);

  return (
    <section className="space-y-3" data-testid="nc-conversa" aria-busy={conversa === null}>
      <h3 className="block text-app-label font-semibold text-lichen">Comentários e anexos</h3>
      {conversa === null && <p className="text-app-label text-lichen">Carregando os comentários…</p>}
      {conversa?.ok === false && (
        <p role="alert" className="rounded bg-status-warn-bg p-2 text-app-body text-status-warn-text">
          Não foi possível carregar os comentários e os anexos.
        </p>
      )}
      {conversa?.ok && (
        <>
          <TarefaConversa
            tarefaId={nc.id}
            comentarios={conversa.comentarios}
            membros={conversa.membros}
            onMudou={recarregar}
            somenteLeitura={somenteLeitura}
          />
          <TarefaAnexos tarefaId={nc.id} anexos={conversa.anexos} onMudou={recarregar} somenteLeitura={somenteLeitura} />
        </>
      )}
    </section>
  );
}
