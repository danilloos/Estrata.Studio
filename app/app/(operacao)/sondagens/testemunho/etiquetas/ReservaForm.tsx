"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ImprimirIcon } from "@/components/icons/acao";
import { inputCls } from "@/components/ui/inputCls";
import { MAX_RESERVA_POR_VEZ } from "@/lib/domain/testemunho/reserva";
import { reservarCodigosAction, type ReservaActionState } from "./actions";

/** Reserva uma faixa de códigos e abre a página de impressão do lote. Só entra na tela de quem pode reservar. */
export function ReservaForm() {
  const router = useRouter();
  const [state, setState] = useState<ReservaActionState>(null);
  const [pending, setPending] = useState(false);
  const erroCampo = state && !state.ok ? state.fieldErrors?.quantidade : undefined;
  const erroGeral = state && !state.ok && !erroCampo ? state.error : undefined;

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPending(true);
    void (async () => {
      try {
        const r = await reservarCodigosAction(null, fd);
        setState(r);
        if (r?.ok) router.push(`/etiquetas/testemunho?lote=${r.loteId}`);
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3" data-testid="reserva-form">
      <div>
        <label htmlFor="quantidade" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Quantos códigos reservar
        </label>
        <input
          id="quantidade"
          name="quantidade"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_RESERVA_POR_VEZ}
          defaultValue={10}
          required
          className={`${inputCls(!!erroCampo)} min-h-[44px] w-40`}
          data-testid="reserva-quantidade"
        />
        <p className="text-app-label text-lichen mt-1">De 1 a {MAX_RESERVA_POR_VEZ} por vez.</p>
        {erroCampo && <p className="text-app-label text-status-block-text mt-1">{erroCampo}</p>}
      </div>
      <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]">
        <ImprimirIcon aria-hidden="true" />
        {pending ? "Reservando..." : "Reservar e imprimir"}
      </button>
      {erroGeral && (
        <p role="alert" className="basis-full text-app-label text-status-block-text">
          {erroGeral}
        </p>
      )}
    </form>
  );
}
