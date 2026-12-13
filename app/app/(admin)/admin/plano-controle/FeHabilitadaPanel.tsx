"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { feLabel } from "@/lib/domain/ficha_catalogo";
import { resolverFeHabilitada, type FeHabilitadaRow } from "@/lib/fe_habilitada/schema";
import {
  salvarFeHabilitadaAction,
  removerFeHabilitadaAction,
} from "./actions";

interface ObraOption {
  id: string;
  nome: string;
}

/**
 * FeHabilitadaPanel (P3) — habilitação de FE por cliente/obra, mesmo
 * molde de escopo do LimitesAceitePanel. Diferente dele, os campos são
 * 14 booleanos independentes (não valores correlacionados) — cada toggle
 * upserta na hora, sem botão "salvar" separado.
 */
export function FeHabilitadaPanel({
  rows,
  obras,
  feCodes,
}: {
  rows: FeHabilitadaRow[];
  obras: ObraOption[];
  feCodes: readonly string[];
}) {
  const router = useRouter();
  const [obraId, setObraId] = useState<string>("");
  const [pendingFe, setPendingFe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const escopoId = obraId === "" ? null : obraId;

  function overrideNoEscopo(feCode: string): FeHabilitadaRow | undefined {
    return rows.find((r) => r.fe_code === feCode && (r.obra_id ?? "") === obraId);
  }

  function efetivo(feCode: string): boolean {
    return resolverFeHabilitada(feCode, rows, escopoId);
  }

  function onToggle(feCode: string) {
    setPendingFe(feCode);
    setError(null);
    void (async () => {
      try {
        const result = await salvarFeHabilitadaAction({
          obraId: escopoId,
          feCode,
          habilitada: !efetivo(feCode),
        });
        if (result.ok) {
          router.refresh();
        } else {
          setError(result.error);
        }
      } finally {
        setPendingFe(null);
      }
    })();
  }

  function onUsarPadrao(id: string) {
    setError(null);
    void (async () => {
      const result = await removerFeHabilitadaAction(id);
      if (result.ok) router.refresh();
      else setError(result.error);
    })();
  }

  return (
    <section
      className="rounded-card bg-paper elev-lattice p-5 space-y-4"
      data-testid="fe-habilitada-panel"
    >
      <div>
        <h2 className="font-display text-app-card text-forest-ink">
          FEs habilitadas
        </h2>
        <p className="mt-0.5 text-app-label text-lichen max-w-xl">
          Controla quais fichas de ensaio aparecem em <strong>Nova ficha</strong>{" "}
          pra cada obra. Desligada = some do wizard. Sem configuração = habilitada.
        </p>
      </div>

      <label className="block max-w-xs">
        <span className="text-app-label font-medium text-lichen">Escopo</span>
        <select
          value={obraId}
          onChange={(e) => setObraId(e.target.value)}
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body text-forest-ink"
          data-testid="fe-habilitada-escopo"
        >
          <option value="">Default do cliente</option>
          {obras.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nome}
            </option>
          ))}
        </select>
      </label>

      {error && (
        <p role="alert" className="text-app-body text-status-block-text">
          {error}
        </p>
      )}

      <ul className="divide-y divide-parchment data-border rounded-card bg-paper">
        {feCodes.map((fe) => {
          const override = overrideNoEscopo(fe);
          const habilitada = efetivo(fe);
          return (
            <li
              key={fe}
              className="flex items-center justify-between gap-3 px-3 py-2"
              data-testid={`fe-habilitada-row-${fe}`}
            >
              <div className="min-w-0">
                <span className="font-mono text-app-eyebrow uppercase text-lichen">
                  {fe}
                </span>
                <span className="ml-2 text-app-body text-forest-ink">
                  {feLabel(fe, false)}
                </span>
                {!override && (
                  <span className="ml-2 text-app-label text-mist">
                    (padrão — herdado)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                {override && obraId !== "" && (
                  <button
                    type="button"
                    onClick={() => onUsarPadrao(override.id)}
                    className="text-app-label text-lichen hover:underline"
                    data-testid={`fe-habilitada-usar-padrao-${fe}`}
                  >
                    usar padrão
                  </button>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={habilitada}
                  aria-label={`${habilitada ? "Desabilitar" : "Habilitar"} ${fe}`}
                  disabled={pendingFe === fe}
                  onClick={() => onToggle(fe)}
                  className={
                    "relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-60 " +
                    (habilitada ? "bg-status-ok-dot" : "bg-parchment")
                  }
                  data-testid={`fe-habilitada-toggle-${fe}`}
                >
                  <span
                    className={
                      "inline-block h-4 w-4 transform rounded-full bg-paper transition-transform " +
                      (habilitada ? "translate-x-6" : "translate-x-1")
                    }
                  />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
