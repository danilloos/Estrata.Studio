"use client";

import { useState, useTransition } from "react";
import type { ParametroNcMediaLote } from "@/lib/tarefa/nc/status";
import { abrirNcMediaLoteAction } from "./actions_nc";

/** Botão "Abrir NC" do selo reprovado da média (T-227 S4.4, DECISÃO-65). */
export function AbrirNcMediaLoteButton({ loteId, parametro }: { loteId: string; parametro: ParametroNcMediaLote }) {
  const [pending, start] = useTransition();
  const [resultado, setResultado] = useState<{ ok: boolean; msg: string } | null>(null);

  function abrir() {
    start(async () => {
      const r = await abrirNcMediaLoteAction(loteId, parametro);
      if (!r.ok) setResultado({ ok: false, msg: r.error });
      else
        setResultado({
          ok: true,
          msg: r.jaExistia ? "Já existe NC aberta para este lote e parâmetro." : "NC aberta. Veja no quadro de NC.",
        });
    });
  }

  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={abrir}
        disabled={pending}
        className="px-3 py-1 rounded border border-subtle text-sm font-semibold text-forest-ink disabled:opacity-60"
      >
        Abrir NC
      </button>
      {resultado && (
        <p
          role={resultado.ok ? "status" : "alert"}
          className={resultado.ok ? "text-xs text-forest-ink" : "text-xs text-status-block-dot"}
        >
          {resultado.msg}{" "}
          {resultado.ok && (
            <a href="/nc" className="underline">
              Ir para /nc
            </a>
          )}
        </p>
      )}
    </div>
  );
}
