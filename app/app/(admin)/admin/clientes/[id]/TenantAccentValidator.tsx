"use client";

import { useMemo, useState } from "react";
import { validateAccent } from "@/lib/theme/accent";

/**
 * TenantAccentValidator (DS §Admin) — seletor de cor + os 3 pontos de
 * contraste, recalculados a cada digitação. Preview live da rampa.
 */
export function TenantAccentValidator({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (hex: string) => void;
  error?: string;
}) {
  const [rascunho, setRascunho] = useState(value);

  const validacao = useMemo(() => {
    try {
      return validateAccent(rascunho);
    } catch {
      return null;
    }
  }, [rascunho]);

  function aplicar(hex: string) {
    setRascunho(hex);
    if (/^#[0-9A-Fa-f]{6}$/.test(hex)) onChange(hex);
  }

  return (
    <div className="rounded-card bg-paper p-5 elev-lattice">
      <div className="flex items-center gap-2.5 mb-4">
        <span className="pill-category">Concessões</span>
        <span className="font-display text-app-card text-forest-ink">
          Acento do tenant
        </span>
      </div>

      <label className="block">
        <span className="text-app-label font-medium text-lichen">
          Cor de origem
        </span>
        <div className="mt-1.5 flex gap-2">
          <input
            type="color"
            value={/^#[0-9A-Fa-f]{6}$/.test(rascunho) ? rascunho : "#22B8B5"}
            onChange={(e) => aplicar(e.target.value)}
            className="w-11 h-10 rounded-input border border-data cursor-pointer"
            aria-label="Selecionar cor do acento"
          />
          <input
            type="text"
            value={rascunho}
            onChange={(e) => aplicar(e.target.value)}
            className="flex-1 px-3 py-2 rounded-input border border-data font-mono text-app-cell tnum"
            placeholder="#22B8B5"
          />
        </div>
        {error && (
          <p className="mt-1 text-app-label text-status-block-text">{error}</p>
        )}
      </label>

      {validacao && (
        <>
          <p className="mt-4 font-mono text-[9.5px] tracking-[0.06em] text-mist uppercase">
            TenantAccentValidator · 3 pontos
          </p>
          <div className="mt-2 flex flex-col gap-1.5">
            {validacao.checks.map((c) => (
              <div key={c.ponto} className="flex items-center gap-2.5 text-app-cell">
                <span
                  className="w-11 h-6 rounded-sm flex items-center justify-center font-mono text-[10px]"
                  style={{
                    background:
                      c.ponto.includes("Forest Ink")
                        ? "rgb(var(--forest-ink))"
                        : "rgb(var(--parchment))",
                    color: c.passa ? undefined : "rgb(var(--status-block-text))",
                    boxShadow: "0 0 0 1px var(--data-border)",
                  }}
                >
                  {c.ponto.match(/\d+/)?.[0]}
                </span>
                <span className="flex-1 text-lichen">{c.ponto}</span>
                <span
                  className={`font-mono ${
                    c.passa ? "text-status-ok-text" : "text-status-block-text"
                  }`}
                >
                  {c.ratio.toFixed(1).replace(".", ",")}:1 {c.passa ? "✓" : "✕"}
                </span>
              </div>
            ))}
          </div>

          {validacao.calibracoes.length > 0 && (
            <div className="mt-3 rounded-sm bg-status-warn-bg px-3 py-2.5 text-app-label text-status-warn-text">
              {validacao.calibracoes.map((c) => (
                <p key={c.passo} className="leading-snug">
                  Passo {c.passo} calibrado automaticamente de{" "}
                  <span className="font-mono">{c.de}</span> →{" "}
                  <span className="font-mono">{c.para}</span>.
                </p>
              ))}
            </div>
          )}

          <div className="mt-4 flex gap-1.5">
            {(
              [
                [50, validacao.ramp[50]],
                [300, validacao.ramp[300]],
                [500, validacao.ramp[500]],
                [700, validacao.ramp[700]],
                [900, validacao.ramp[900]],
              ] as const
            ).map(([passo, hex]) => (
              <div key={passo} className="flex-1 text-center">
                <div
                  className="h-9 rounded-sm data-border"
                  style={{ background: hex }}
                />
                <span className="font-mono text-[9px] text-stone">{passo}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
