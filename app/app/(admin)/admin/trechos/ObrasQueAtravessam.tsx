"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Modal } from "@/components/ui/Modal";
import { dividirObraAction } from "@/lib/admin/trecho/actions";
import { formatKmRange } from "@/lib/trecho/format";
import type { ObraPrevia, PedacoDivisao } from "@/lib/admin/trecho/schema";

function Pedacos({ pedacos }: { pedacos: PedacoDivisao[] }) {
  return (
    <ul className="mt-1 space-y-0.5 text-app-cell font-mono text-lichen">
      {pedacos.map((p) => (
        <li key={p.th_codigo}>
          {p.th_codigo} · {p.faixas.map((f) => `${f.rodovia} ${formatKmRange(f.km_inicial, f.km_final)}`).join("; ")}
        </li>
      ))}
    </ul>
  );
}

/** Seção "Obras que atravessam mais de um trecho" (T-281, desenho §2.3). */
export function ObrasQueAtravessam({ obras, podeEditar }: { obras: ObraPrevia[]; podeEditar: boolean }) {
  const router = useRouter();
  const [alvo, setAlvo] = useState<ObraPrevia | null>(null);
  const [pending, setPending] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState<string | null>(null);

  function confirmar() {
    if (!alvo) return;
    setPending(true);
    setErro(null);
    void (async () => {
      try {
        const r = await dividirObraAction(alvo.obra_id);
        if (!r.ok) {
          setErro(r.error ?? "Não foi possível dividir a obra.");
          return;
        }
        setFeito(`Obra dividida em ${r.pedacos ?? 0} obras.`);
        setAlvo(null);
        router.refresh();
      } finally {
        setPending(false);
      }
    })();
  }

  const quantos = alvo?.situacao.tipo === "dividir" ? alvo.situacao.pedacos.length : 0;

  return (
    <section aria-labelledby="atravessam-titulo" className="rounded-card bg-paper elev-lattice p-4">
      <h2 id="atravessam-titulo" className="font-display text-app-h2 text-forest-ink">
        Obras que atravessam mais de um trecho
      </h2>
      {feito && (
        <p className="mt-2 text-app-body text-status-ok-text" role="status">
          {feito}
        </p>
      )}
      {obras.length === 0 ? (
        <p className="mt-3 text-app-body text-lichen">Nenhuma obra atravessa mais de um trecho homogêneo.</p>
      ) : (
        <ul className="mt-3 divide-y divide-[rgba(0,31,31,0.08)]">
          {obras.map((o) => (
            <li key={o.obra_id} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="text-app-body text-forest-ink">
                  {o.nome}
                  {o.codigo && <span className="ml-2 font-mono text-app-cell text-mist">{o.codigo}</span>}
                </p>
                {o.situacao.tipo === "dividir" && (
                  <>
                    <p className="text-app-label text-lichen">Vai virar:</p>
                    <Pedacos pedacos={o.situacao.pedacos} />
                  </>
                )}
                {o.situacao.tipo === "bloqueada" && (
                  <div className="text-app-label text-status-warn-text">
                    <p>Não pode ser dividida automaticamente. Fica para o administrador resolver.</p>
                    <ul className="mt-0.5 list-disc pl-4">
                      {o.situacao.motivos.map((m) => (
                        <li key={m}>{m}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {o.situacao.tipo === "inteira_por_regra" && (
                  <p className="text-app-label text-lichen">
                    Fica inteira por regra: obra de todo o sistema rodoviário, sem tipo.
                  </p>
                )}
              </div>
              {podeEditar && o.situacao.tipo === "dividir" && (
                <button
                  type="button"
                  className="btn btn-sm shrink-0"
                  onClick={() => {
                    setErro(null);
                    setFeito(null);
                    setAlvo(o);
                  }}
                >
                  Dividir
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      <Modal open={alvo !== null} onOpenChange={(a) => !a && !pending && setAlvo(null)} titulo="Dividir a obra?" maxW="lg">
        <p className="text-app-body text-forest-ink">{alvo?.nome}</p>
        <p className="mt-2 text-app-body text-lichen">
          A obra será dividida em {quantos} obras, uma por trecho. A obra original fica guardada como item do contrato.
        </p>
        {erro && (
          <p className="mt-2 text-app-label text-status-block-text" role="alert">
            {erro}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn btn-sm" disabled={pending} onClick={() => setAlvo(null)}>
            Cancelar
          </button>
          <button type="button" className="btn btn-fill btn-sm" disabled={pending} onClick={confirmar}>
            {pending ? "Dividindo…" : "Dividir obra"}
          </button>
        </div>
      </Modal>
    </section>
  );
}
