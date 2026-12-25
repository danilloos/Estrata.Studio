"use client";

/**
 * EstudoConcretoFormPanel — cadastro/edição de traço de concreto (T-71).
 * React 18 — useState pending manual.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  createEstudoConcretoAction,
  updateEstudoConcretoAction,
  type EstudoConcretoActionState,
} from "./actions";
import type { EstudoConcretoDetalheRow } from "@/lib/estudo_concreto/schema";

import { inputCls } from "@/components/ui/inputCls";
import { SalvarIcon } from "@/components/icons/acao";
export interface EstudoConcretoFormPanelProps {
  estudo?: EstudoConcretoDetalheRow;
}


export function EstudoConcretoFormPanel({ estudo }: EstudoConcretoFormPanelProps) {
  const router = useRouter();
  const isEdit = !!estudo;
  const [state, setState] = useState<EstudoConcretoActionState>(null);
  const [pending, setPending] = useState(false);

  const fieldError = (field: string): string | undefined => {
    if (state && !state.ok && state.fieldErrors) return state.fieldErrors[field];
    return undefined;
  };

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPending(true);
    void (async () => {
      try {
        const action = isEdit ? updateEstudoConcretoAction : createEstudoConcretoAction;
        const result = await action(null, fd);
        setState(result);
        if (result?.ok) {
          router.push(`/estudos/concreto/${result.id}`);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5 max-w-2xl" data-testid="estudo-concreto-form">
      {isEdit && <input type="hidden" name="id" value={estudo!.id} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="numero" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Número *
          </label>
          <input id="numero" name="numero" defaultValue={estudo?.numero ?? ""} required
            placeholder="Ex.: TC-001" className={inputCls(!!fieldError("numero"))}
            data-testid="estudo-concreto-input-numero" />
          {fieldError("numero") && <p className="text-app-label text-status-block-text mt-1">{fieldError("numero")}</p>}
        </div>
        <div>
          <label htmlFor="tipo_concreto" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Tipo de concreto
          </label>
          <input id="tipo_concreto" name="tipo_concreto" defaultValue={estudo?.tipo_concreto ?? ""}
            placeholder="Ex.: CCP pavimento rígido" className={inputCls(false)} />
        </div>
      </div>

      <fieldset className="border border-subtle rounded-md p-4 space-y-4">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">
          Valores alvo (referenciados pelas fichas FE07/FE08)
        </legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="fck_alvo_mpa" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              fck alvo — compressão (MPa)
            </label>
            <input id="fck_alvo_mpa" name="fck_alvo_mpa" type="text" inputMode="decimal"
              defaultValue={estudo?.fck_alvo_mpa ?? ""} className={inputCls(false)}
              data-testid="estudo-concreto-input-fck" />
          </div>
          <div>
            <label htmlFor="fctm_alvo_mpa" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              fctM alvo — tração na flexão (MPa)
            </label>
            <input id="fctm_alvo_mpa" name="fctm_alvo_mpa" type="text" inputMode="decimal"
              defaultValue={estudo?.fctm_alvo_mpa ?? ""} className={inputCls(false)}
              data-testid="estudo-concreto-input-fctm" />
          </div>
          <div>
            <label htmlFor="consumo_cimento_alvo_kgm3" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Consumo de cimento alvo (kg/m³)
            </label>
            <input id="consumo_cimento_alvo_kgm3" name="consumo_cimento_alvo_kgm3" type="text" inputMode="decimal"
              defaultValue={estudo?.consumo_cimento_alvo_kgm3 ?? ""} className={inputCls(false)} />
          </div>
          <div>
            <label htmlFor="abatimento_alvo_mm" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Abatimento alvo (mm)
            </label>
            <input id="abatimento_alvo_mm" name="abatimento_alvo_mm" type="text" inputMode="decimal"
              defaultValue={estudo?.abatimento_alvo_mm ?? ""} className={inputCls(false)} />
          </div>
          <div>
            <label htmlFor="relacao_agua_cimento_alvo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Relação água/cimento alvo
            </label>
            <input id="relacao_agua_cimento_alvo" name="relacao_agua_cimento_alvo" type="text" inputMode="decimal"
              defaultValue={estudo?.relacao_agua_cimento_alvo ?? ""} className={inputCls(false)} />
          </div>
        </div>
      </fieldset>

      <div>
        <label htmlFor="observacao" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Observação
        </label>
        <textarea id="observacao" name="observacao" rows={3} defaultValue={estudo?.observacao ?? ""} className={inputCls(false)} />
      </div>

      <label className="flex items-center gap-2 text-app-body text-forest-ink">
        <input type="checkbox" name="ativo" defaultChecked={estudo?.ativo ?? true} />
        Ativo
      </label>

      {state && !state.ok && state.error && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="estudo-concreto-form-error">{state.error}</p>
      )}

      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={pending}
          className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-2 whitespace-nowrap"
          data-testid="estudo-concreto-btn-salvar">
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : isEdit ? "Atualizar" : "Cadastrar"}
        </button>
        <button type="button" onClick={() => router.push("/estudos")}
          className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors">
          Cancelar
        </button>
      </div>
    </form>
  );
}
