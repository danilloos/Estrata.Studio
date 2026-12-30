"use client";

import { useEffect, useState } from "react";
import { FUSO_PADRAO, formatTimestamp } from "@/lib/domain/format";
import { descreverEventoNc, type LinhaDoTempoResultado } from "@/lib/tarefa/nc/contestacao";

/** Linha do tempo da NC (0242): abertura, trocas de etapa e ligação com a NC anterior ou seguinte. Lida ao abrir. */
export function NcLinhaDoTempo({ ncId, carregar }: { ncId: string; carregar: (tarefaId: string) => Promise<LinhaDoTempoResultado> }) {
  const [r, setR] = useState<LinhaDoTempoResultado | null>(null);
  useEffect(() => {
    let vivo = true;
    carregar(ncId)
      .then((novo) => vivo && setR(novo))
      .catch(() => vivo && setR({ ok: false }));
    return () => {
      vivo = false;
    };
  }, [carregar, ncId]);

  if (!r) return null;
  if (!r.ok) {
    return (
      <p role="alert" className="rounded bg-status-warn-bg p-2 text-app-body text-status-warn-text">
        Não foi possível carregar a linha do tempo.
      </p>
    );
  }
  if (r.itens.length === 0) return null;
  return (
    <section className="space-y-2" data-testid="nc-linha-do-tempo">
      <h3 className="block text-app-label font-semibold text-lichen">Linha do tempo</h3>
      <ol className="divide-y divide-data text-app-body text-forest-ink">
        {r.itens.map((e, i) => (
          <li key={`${e.ordem}-${e.quando}-${i}`} className="py-2 first:pt-0 last:pb-0">
            <p className="font-semibold">{descreverEventoNc(e)}</p>
            <p className="text-app-label text-lichen">
              {e.quem_nome ? `${e.quem_nome} em ` : ""}
              {formatTimestamp(e.quando, FUSO_PADRAO)}
            </p>
            {e.motivo && <p className="whitespace-pre-wrap break-words">{e.motivo}</p>}
            {e.nc_id && (
              <p>
                {e.evento === "abertura" ? "Veio depois da " : "Tratamento novo na "}
                <a href={`/nc?nc=${e.nc_id}`} className="underline">{e.nc_numero ?? "outra NC"}</a>.
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
