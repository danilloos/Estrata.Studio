"use client";

/**
 * EquipamentoFormPanel — cadastro/edição de equipamento (T-69).
 * Espelha EmpreiteiraFormPanel (React 18 — useState pending, sem
 * startTransition/useActionState, armadilha conhecida).
 */

import { useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import {
  createEquipamentoAction,
  updateEquipamentoAction,
  type EquipamentoActionState,
} from "./actions";
import { EQUIPAMENTO_TIPOS, EQUIPAMENTO_TIPO_LABEL, type EquipamentoDetalheRow } from "@/lib/equipamento/schema";
import { ENSAIO_CATALOGO } from "@/lib/domain/ensaio_catalogo";
import { ENSAIO_FAMILIA_LABEL } from "@/lib/ensaio/status";

import { inputCls } from "@/components/ui/inputCls";
export interface EquipamentoFormPanelProps {
  equipamento?: EquipamentoDetalheRow;
}


// Agrupa o catálogo por familia — mesma fonte usada no datalist de ensaios,
// aqui como checkboxes (capacidades declaradas do equipamento).
const CATALOGO_POR_FAMILIA = ENSAIO_CATALOGO.reduce<
  Record<string, typeof ENSAIO_CATALOGO extends readonly (infer T)[] ? T[] : never>
>((acc, entry) => {
  (acc[entry.familia] ??= []).push(entry);
  return acc;
}, {});

export function EquipamentoFormPanel({ equipamento }: EquipamentoFormPanelProps) {
  const router = useRouter();
  const isEdit = !!equipamento;

  const [state, setState] = useState<EquipamentoActionState>(null);
  const [pending, setPending] = useState(false);
  const [tiposSelecionados, setTiposSelecionados] = useState<Set<string>>(
    new Set(equipamento?.tipos_ensaio ?? [])
  );

  const fieldError = (field: string): string | undefined => {
    if (state && !state.ok && state.fieldErrors) return state.fieldErrors[field];
    return undefined;
  };

  const toggleTipo = (slug: string) => {
    setTiposSelecionados((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    fd.delete("tipos_ensaio");
    for (const slug of tiposSelecionados) fd.append("tipos_ensaio", slug);

    setPending(true);
    void (async () => {
      try {
        const action = isEdit ? updateEquipamentoAction : createEquipamentoAction;
        const result = await action(null, fd);
        setState(result);
        if (result?.ok) {
          router.push(`/equipamentos/${result.id}`);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5 max-w-2xl" data-testid="equipamento-form">
      {isEdit && <input type="hidden" name="id" value={equipamento!.id} />}

      <div>
        <label htmlFor="descricao" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Descrição *
        </label>
        <input
          id="descricao"
          name="descricao"
          defaultValue={equipamento?.descricao ?? ""}
          required
          placeholder="Ex.: Balança de precisão 30kg"
          className={inputCls(!!fieldError("descricao"))}
          data-testid="equipamento-input-descricao"
        />
        {fieldError("descricao") && (
          <p className="text-app-label text-status-block-text mt-1">{fieldError("descricao")}</p>
        )}
      </div>

      <div>
        <label htmlFor="tipo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Tipo
        </label>
        <select
          id="tipo"
          name="tipo"
          defaultValue={equipamento?.tipo ?? ""}
          className={inputCls(false)}
          data-testid="equipamento-input-tipo"
        >
          <option value="">Sem tipo</option>
          {EQUIPAMENTO_TIPOS.map((t) => (
            <option key={t} value={t}>{EQUIPAMENTO_TIPO_LABEL[t]}</option>
          ))}
        </select>
        <p className="text-app-label text-lichen mt-1">Só termômetro com calibração vigente aparece na saída de carga.</p>
      </div>

      <div>
        <label htmlFor="marca" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Marca
        </label>
        <input
          id="marca"
          name="marca"
          defaultValue={equipamento?.marca ?? ""}
          className={inputCls(false)}
          data-testid="equipamento-input-marca"
        />
      </div>

      <fieldset className="border border-subtle rounded-md p-4 space-y-4">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">
          Certificado de calibração
        </legend>
        <div>
          <label htmlFor="numero_certificado" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Número do certificado
          </label>
          <input
            id="numero_certificado"
            name="numero_certificado"
            defaultValue={equipamento?.numero_certificado ?? ""}
            className={inputCls(false)}
            data-testid="equipamento-input-certificado"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="data_calibracao" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Data da calibração
            </label>
            <input
              id="data_calibracao"
              name="data_calibracao"
              type="date"
              defaultValue={equipamento?.data_calibracao ?? ""}
              className={inputCls(!!fieldError("data_calibracao"))}
              data-testid="equipamento-input-data-calibracao"
            />
          </div>
          <div>
            <label htmlFor="data_validade" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Validade do certificado
            </label>
            <input
              id="data_validade"
              name="data_validade"
              type="date"
              defaultValue={equipamento?.data_validade ?? ""}
              className={inputCls(!!fieldError("data_validade"))}
              data-testid="equipamento-input-data-validade"
            />
          </div>
        </div>
      </fieldset>

      <fieldset className="border border-subtle rounded-md p-4 space-y-3">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">
          Tipos de ensaio que este equipamento realiza
        </legend>
        {Object.entries(CATALOGO_POR_FAMILIA).map(([familia, entries]) => (
          <div key={familia}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-lichen mb-1.5">
              {ENSAIO_FAMILIA_LABEL[familia as keyof typeof ENSAIO_FAMILIA_LABEL] ?? familia}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {entries.map((entry) => (
                <label
                  key={entry.tipo_slug}
                  className="flex items-center gap-1.5 text-app-body text-forest-ink cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={tiposSelecionados.has(entry.tipo_slug)}
                    onChange={() => toggleTipo(entry.tipo_slug)}
                    data-testid={`equipamento-tipo-${entry.tipo_slug}`}
                  />
                  {entry.label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>

      <div>
        <label htmlFor="observacao" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Observação
        </label>
        <textarea
          id="observacao"
          name="observacao"
          defaultValue={equipamento?.observacao ?? ""}
          rows={3}
          className={inputCls(false)}
        />
      </div>

      <label className="flex items-center gap-2 text-app-body text-forest-ink">
        <input type="checkbox" name="ativo" defaultChecked={equipamento?.ativo ?? true} />
        Ativo
      </label>

      {state && !state.ok && state.error && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="equipamento-form-error">
          {state.error}
        </p>
      )}

      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="equipamento-btn-salvar"
        >
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : isEdit ? "Atualizar" : "Cadastrar"}
        </button>
        <button
          type="button"
          onClick={() => router.push("/equipamentos")}
          className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
