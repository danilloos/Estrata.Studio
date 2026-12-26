"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AnularIcon } from "@/components/icons/acao";
import { Modal } from "@/components/ui/Modal";
import { inputCls } from "@/components/ui/inputCls";
import { MOTIVO_ANULACAO_MAX } from "@/lib/domain/testemunho/reserva";
import { anularCodigoAction, type AnulacaoActionState } from "./actions";

/** Anula um código reservado e sem uso. Pede o motivo (obrigatório, fica no registro). Só para gestor e administrador. */
export function AnularCodigo({ reservaId, codigo }: { reservaId: string; codigo: string }) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [state, setState] = useState<AnulacaoActionState>(null);
  const [pending, setPending] = useState(false);
  const erroCampo = state && !state.ok ? state.fieldErrors?.motivo : undefined;
  const erroGeral = state && !state.ok && !erroCampo ? state.error : undefined;

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPending(true);
    void (async () => {
      try {
        const r = await anularCodigoAction(null, fd);
        setState(r);
        if (r?.ok) {
          setAberto(false);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setAberto(true)}
        className="btn btn-outline btn-sm inline-flex items-center gap-2 whitespace-nowrap min-h-[44px]"
        data-testid={`anular-${codigo}`}
      >
        <AnularIcon aria-hidden="true" />
        Anular
      </button>
      <Modal
        open={aberto}
        onOpenChange={setAberto}
        titulo={`Anular ${codigo}`}
        descricao="O código anulado não volta a ser usado e a contagem não recua."
        maxW="lg"
      >
        <form onSubmit={onSubmit} className="space-y-4 p-5">
          <input type="hidden" name="reservaId" value={reservaId} />
          <div>
            <label htmlFor={`motivo-${reservaId}`} className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Motivo da anulação *
            </label>
            <textarea
              id={`motivo-${reservaId}`}
              name="motivo"
              rows={3}
              maxLength={MOTIVO_ANULACAO_MAX}
              required
              className={inputCls(!!erroCampo)}
            />
            {erroCampo && <p className="text-app-label text-status-block-text mt-1">{erroCampo}</p>}
          </div>
          {erroGeral && (
            <p role="alert" className="text-app-label text-status-block-text">
              {erroGeral}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAberto(false)} className="btn btn-outline btn-sm min-h-[44px]">
              Cancelar
            </button>
            <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 min-h-[44px]">
              <AnularIcon aria-hidden="true" />
              {pending ? "Anulando..." : "Anular código"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}
