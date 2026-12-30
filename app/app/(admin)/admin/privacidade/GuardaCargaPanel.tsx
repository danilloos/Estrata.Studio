"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FormPanel } from "@/components/ui/FormPanel";
import { SalvarIcon } from "@/components/icons/acao";
import type { AdminActionState } from "@/lib/admin/_shared";
import { ESPERA_DIAS, GUARDA_ANOS_MAX } from "@/lib/lgpd/guarda_carga";
import { definirGuardaCargaAction } from "@/lib/lgpd/guarda_carga_actions";

/** Define, muda ou retira o prazo de guarda das cargas do cliente (migration 0256). */
export function GuardaCargaPanel({ anos }: { anos: number | null }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [valor, setValor] = useState(anos === null ? "" : String(anos));
  const [state, setState] = useState<AdminActionState | null>(null);
  const [pending, setPending] = useState(false);
  const erroAnos = state?.fieldErrors?.anos;

  async function enviar(novo: number | null) {
    setPending(true);
    try {
      const r = await definirGuardaCargaAction({ anos: novo });
      setState(r);
      if (r.ok) {
        setAberto(false);
        router.refresh();
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <FormPanel
      title="Prazo de guarda das cargas"
      subtitle="Vale para todas as obras deste cliente."
      ctaLabel={anos === null ? "Definir prazo" : "Mudar prazo"}
      open={aberto}
      onOpenChange={setAberto}
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void enviar(valor.trim() === "" ? NaN : Number(valor));
        }}
        className="space-y-4"
      >
        <label className="block">
          <span className="text-app-label font-medium text-lichen">Prazo em anos, contado da data da carga</span>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={GUARDA_ANOS_MAX}
            step={1}
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            aria-invalid={erroAnos ? true : undefined}
            aria-describedby={erroAnos ? "guarda-erro" : undefined}
            className="mt-1 w-32 px-3 py-2 rounded-input border border-data text-app-body tnum block"
          />
          {erroAnos && (
            <span id="guarda-erro" className="mt-1 block text-app-label text-status-block-text">
              {erroAnos}
            </span>
          )}
        </label>

        <p className="rounded-input bg-status-warn-bg p-3 text-app-body text-status-warn-text">
          O que for apagado não volta. O prazo começa a valer {ESPERA_DIAS} dias depois de salvo. Até lá, você pode mudar ou
          retirar.
        </p>

        {state && !state.ok && state.error && (
          <p role="alert" className="text-app-label text-status-block-text">{state.error}</p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap">
            <SalvarIcon width={20} height={20} />
            {pending ? "Salvando…" : "Salvar prazo"}
          </button>
          {anos !== null && (
            <button type="button" disabled={pending} onClick={() => void enviar(null)} className="btn btn-outline btn-sm whitespace-nowrap">
              Retirar prazo
            </button>
          )}
          <button type="button" onClick={() => setAberto(false)} className="btn btn-outline btn-sm">
            Cancelar
          </button>
        </div>
      </form>
    </FormPanel>
  );
}
