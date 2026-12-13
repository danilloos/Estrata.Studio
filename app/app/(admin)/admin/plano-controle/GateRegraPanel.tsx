"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  GATE_CODES,
  GATE_CODE_LABEL,
  GATE_DEFAULTS,
  resolverGateEfetivo,
  type GateRegraRow,
} from "@/lib/gate/schema";
import {
  salvarGateRegraAction,
  removerGateRegraAction,
} from "./actions";

interface ObraOption {
  id: string;
  nome: string;
}

/**
 * GateRegraPanel (P4) — 1 mecanismo pras 4 ações nomeadas (validar ficha,
 * bloquear lote, fechar período, aprovar dosagem). Mesmo molde do
 * `FeHabilitadaPanel`: toggle por escopo, upsert imediato.
 *
 * `exige_gestor` só aparece pra gates com `GATE_DEFAULTS[...].gestorConfiguravel`
 * — validar_ficha/fechar_periodo têm piso de RLS fixo (ficha_write/pm_write)
 * que este toggle não sobrescreve, então a UI não oferece um controle que
 * mentiria (ver comentário em lib/gate/schema.ts).
 */
export function GateRegraPanel({
  rows,
  obras,
}: {
  rows: GateRegraRow[];
  obras: ObraOption[];
}) {
  const router = useRouter();
  const [obraId, setObraId] = useState<string>("");
  const [pendingGate, setPendingGate] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const escopoId = obraId === "" ? null : obraId;

  function overrideNoEscopo(gateCode: string): GateRegraRow | undefined {
    return rows.find((r) => r.gate_code === gateCode && (r.obra_id ?? "") === obraId);
  }

  function efetivo(gateCode: (typeof GATE_CODES)[number]) {
    return resolverGateEfetivo(gateCode, rows, escopoId);
  }

  function onToggleJustificativa(gateCode: (typeof GATE_CODES)[number]) {
    const atual = efetivo(gateCode);
    salvar(gateCode, atual.exigeGestor, !atual.exigeJustificativa);
  }

  function onToggleGestor(gateCode: (typeof GATE_CODES)[number]) {
    const atual = efetivo(gateCode);
    salvar(gateCode, !atual.exigeGestor, atual.exigeJustificativa);
  }

  function salvar(gateCode: string, exigeGestor: boolean, exigeJustificativa: boolean) {
    setPendingGate(gateCode);
    setError(null);
    void (async () => {
      try {
        const result = await salvarGateRegraAction({
          obraId: escopoId,
          gateCode,
          exigeGestor,
          exigeJustificativa,
        });
        if (result.ok) router.refresh();
        else setError(result.error);
      } finally {
        setPendingGate(null);
      }
    })();
  }

  function onUsarPadrao(id: string) {
    setError(null);
    void (async () => {
      const result = await removerGateRegraAction(id);
      if (result.ok) router.refresh();
      else setError(result.error);
    })();
  }

  return (
    <section
      className="rounded-card bg-paper elev-lattice p-5 space-y-4"
      data-testid="gate-regra-panel"
    >
      <div>
        <h2 className="font-display text-app-card text-forest-ink">
          Gates de aprovação
        </h2>
        <p className="mt-0.5 text-app-label text-lichen max-w-xl">
          Controla justificativa (todas) e papel exigido (só onde não há
          trava de segurança fixa) pras 4 ações de gestão.
        </p>
      </div>

      <label className="block max-w-xs">
        <span className="text-app-label font-medium text-lichen">Escopo</span>
        <select
          value={obraId}
          onChange={(e) => setObraId(e.target.value)}
          className="mt-1 w-full px-3 py-2 rounded-input border border-data text-app-body text-forest-ink"
          data-testid="gate-regra-escopo"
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
        {GATE_CODES.map((code) => {
          const override = overrideNoEscopo(code);
          const atual = efetivo(code);
          const { gestorConfiguravel } = GATE_DEFAULTS[code];
          return (
            <li
              key={code}
              className="flex flex-col gap-2 px-3 py-3"
              data-testid={`gate-regra-row-${code}`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <span className="text-app-body font-semibold text-forest-ink">
                    {GATE_CODE_LABEL[code]}
                  </span>
                  {!override && (
                    <span className="ml-2 text-app-label text-mist">(padrão — herdado)</span>
                  )}
                </div>
                {override && obraId !== "" && (
                  <button
                    type="button"
                    onClick={() => onUsarPadrao(override.id)}
                    className="text-app-label text-lichen hover:underline shrink-0"
                    data-testid={`gate-regra-usar-padrao-${code}`}
                  >
                    usar padrão
                  </button>
                )}
              </div>

              <div className="flex items-center gap-6">
                <ToggleField
                  label="Exige justificativa"
                  checked={atual.exigeJustificativa}
                  disabled={pendingGate === code}
                  onClick={() => onToggleJustificativa(code)}
                  testId={`gate-regra-justificativa-${code}`}
                />
                {gestorConfiguravel ? (
                  <ToggleField
                    label="Exige gestor/admin"
                    checked={atual.exigeGestor}
                    disabled={pendingGate === code}
                    onClick={() => onToggleGestor(code)}
                    testId={`gate-regra-gestor-${code}`}
                  />
                ) : (
                  <span className="text-app-label text-mist" data-testid={`gate-regra-gestor-fixo-${code}`}>
                    {code === "aprovar_dosagem"
                      ? "Sempre exige o admin do cliente — trava de segurança fixa"
                      : "Sempre exige gestor/admin — trava de segurança fixa"}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ToggleField({
  label,
  checked,
  disabled,
  onClick,
  testId,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={
          "relative inline-flex h-5 w-9 items-center rounded-full transition-colors disabled:opacity-60 " +
          (checked ? "bg-status-ok-dot" : "bg-parchment")
        }
        data-testid={testId}
      >
        <span
          className={
            "inline-block h-3.5 w-3.5 transform rounded-full bg-paper transition-transform " +
            (checked ? "translate-x-4" : "translate-x-1")
          }
        />
      </button>
      <span className="text-app-label text-lichen">{label}</span>
    </div>
  );
}
