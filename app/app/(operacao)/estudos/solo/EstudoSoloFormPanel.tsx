"use client";

/**
 * EstudoSoloFormPanel — cadastro/edição de estudo de solo (T-71).
 * React 18 — useState pending manual (armadilha startTransition(async) documentada).
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  createEstudoSoloAction,
  updateEstudoSoloAction,
  type EstudoSoloActionState,
} from "./actions";
import type { EstudoSoloDetalheRow } from "@/lib/estudo_solo/schema";
import {
  ESTUDO_SOLO_TIPOS_FONTE,
  ESTUDO_SOLO_TIPO_FONTE_LABEL,
} from "@/lib/estudo_solo/schema";
import type { JazidaOption } from "@/lib/jazida/schema";

import { inputCls } from "@/components/ui/inputCls";
import { SalvarIcon } from "@/components/icons/acao";
export interface EstudoSoloFormPanelProps {
  estudo?: EstudoSoloDetalheRow;
  /** Fase 5: opções do select "Jazida cadastrada" (vazio = sem vínculo). */
  jazidas?: JazidaOption[];
}


export function EstudoSoloFormPanel({ estudo, jazidas = [] }: EstudoSoloFormPanelProps) {
  const router = useRouter();
  const isEdit = !!estudo;
  const [state, setState] = useState<EstudoSoloActionState>(null);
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
        const action = isEdit ? updateEstudoSoloAction : createEstudoSoloAction;
        const result = await action(null, fd);
        setState(result);
        if (result?.ok) {
          router.push(`/estudos/solo/${result.id}`);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5 max-w-2xl" data-testid="estudo-solo-form">
      {isEdit && <input type="hidden" name="id" value={estudo!.id} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="numero" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Número *
          </label>
          <input id="numero" name="numero" defaultValue={estudo?.numero ?? ""} required
            placeholder="Ex.: ES-001" className={inputCls(!!fieldError("numero"))}
            data-testid="estudo-solo-input-numero" />
          {fieldError("numero") && <p className="text-app-label text-status-block-text mt-1">{fieldError("numero")}</p>}
        </div>
        <div>
          <label htmlFor="tipo_fonte" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Tipo de fonte *
          </label>
          <select id="tipo_fonte" name="tipo_fonte" defaultValue={estudo?.tipo_fonte ?? "jazida"}
            className={inputCls(!!fieldError("tipo_fonte"))} data-testid="estudo-solo-select-tipo-fonte">
            {ESTUDO_SOLO_TIPOS_FONTE.map((t) => (
              <option key={t} value={t}>{ESTUDO_SOLO_TIPO_FONTE_LABEL[t]}</option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="nome_fonte" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Nome da fonte *
        </label>
        <input id="nome_fonte" name="nome_fonte" defaultValue={estudo?.nome_fonte ?? ""} required
          placeholder="Ex.: Jazida Km 42 — BR-116" className={inputCls(!!fieldError("nome_fonte"))}
          data-testid="estudo-solo-input-nome-fonte" />
        {fieldError("nome_fonte") && <p className="text-app-label text-status-block-text mt-1">{fieldError("nome_fonte")}</p>}
      </div>

      {jazidas.length > 0 && (
        <div>
          <label htmlFor="jazida_id" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Jazida cadastrada
          </label>
          <select id="jazida_id" name="jazida_id" defaultValue={estudo?.jazida_id ?? ""}
            className={inputCls(!!fieldError("jazida_id"))} data-testid="estudo-solo-select-jazida">
            <option value="">Sem vínculo (fonte textual apenas)</option>
            {jazidas.map((j) => (
              <option key={j.id} value={j.id}>{j.codigo} — {j.nome_curto}</option>
            ))}
          </select>
          <p className="text-app-label text-lichen mt-1">
            Vincula o estudo ao histórico de caracterização da jazida (pontos de coleta, fotos,
            estudos). O nome da fonte acima permanece como registro textual.
          </p>
        </div>
      )}

      <div>
        <label htmlFor="material_tipo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Tipo de material
        </label>
        <input id="material_tipo" name="material_tipo" defaultValue={estudo?.material_tipo ?? ""}
          placeholder="Ex.: Argila arenosa" className={inputCls(false)} />
      </div>

      <fieldset className="border border-subtle rounded-md p-4 space-y-4">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">Valores alvo (Proctor / CBR)</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="isc_alvo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              ISC/CBR alvo (%)
            </label>
            <input id="isc_alvo" name="isc_alvo" type="text" inputMode="decimal" defaultValue={estudo?.isc_alvo ?? ""}
              className={inputCls(false)} data-testid="estudo-solo-input-isc" />
          </div>
          <div>
            <label htmlFor="teor_umidade_otima_alvo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Umidade ótima alvo (%)
            </label>
            <input id="teor_umidade_otima_alvo" name="teor_umidade_otima_alvo" type="text" inputMode="decimal"
              defaultValue={estudo?.teor_umidade_otima_alvo ?? ""} className={inputCls(false)} />
          </div>
          <div>
            <label htmlFor="densidade_maxima_seca_alvo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Densidade máx. seca alvo (g/cm³)
            </label>
            <input id="densidade_maxima_seca_alvo" name="densidade_maxima_seca_alvo" type="text" inputMode="decimal"
              defaultValue={estudo?.densidade_maxima_seca_alvo ?? ""} className={inputCls(false)} />
          </div>
          <div>
            <label htmlFor="expansao_max_alvo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Expansão máxima admitida (%)
            </label>
            <input id="expansao_max_alvo" name="expansao_max_alvo" type="text" inputMode="decimal"
              defaultValue={estudo?.expansao_max_alvo ?? ""} className={inputCls(false)} />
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
        <p className="text-app-body text-status-block-text" role="alert" data-testid="estudo-solo-form-error">{state.error}</p>
      )}

      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={pending}
          className="btn btn-fill btn-sm disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center gap-2 whitespace-nowrap"
          data-testid="estudo-solo-btn-salvar">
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
