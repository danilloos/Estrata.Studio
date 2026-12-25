"use client";

/**
 * LaboratorioFormPanel — cadastro/edição de laboratório (T-72).
 * Espelha EquipamentoFormPanel (React 18 — useState pending, sem
 * startTransition/useActionState, armadilha conhecida).
 */

import { useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import {
  createLaboratorioAction,
  updateLaboratorioAction,
  type LaboratorioActionState,
} from "./actions";
import type { LaboratorioDetalheRow } from "@/lib/laboratorio/schema";
import {
  LABORATORIO_TIPOS_DONO,
  LABORATORIO_TIPO_DONO_LABEL,
} from "@/lib/laboratorio/schema";
import { ENSAIO_CATALOGO } from "@/lib/domain/ensaio_catalogo";
import { ENSAIO_FAMILIA_LABEL } from "@/lib/ensaio/status";
import { MapsLinkInput } from "@/components/mapas/MapsLinkInput";

import { inputCls } from "@/components/ui/inputCls";
export interface LaboratorioFormPanelProps {
  laboratorio?: LaboratorioDetalheRow;
  empreiteiras: { id: string; nome: string }[];
}


const CATALOGO_POR_FAMILIA = ENSAIO_CATALOGO.reduce<
  Record<string, typeof ENSAIO_CATALOGO extends readonly (infer T)[] ? T[] : never>
>((acc, entry) => {
  (acc[entry.familia] ??= []).push(entry);
  return acc;
}, {});

export function LaboratorioFormPanel({ laboratorio, empreiteiras }: LaboratorioFormPanelProps) {
  const router = useRouter();
  const isEdit = !!laboratorio;

  const [state, setState] = useState<LaboratorioActionState>(null);
  const [pending, setPending] = useState(false);
  const [tipoDono, setTipoDono] = useState(laboratorio?.tipo_dono ?? "concessionaria");
  const [tiposSelecionados, setTiposSelecionados] = useState<Set<string>>(
    new Set(laboratorio?.tipos_ensaio ?? [])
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
        const action = isEdit ? updateLaboratorioAction : createLaboratorioAction;
        const result = await action(null, fd);
        setState(result);
        if (result?.ok) {
          router.push(`/laboratorios/${result.id}`);
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5 max-w-2xl" data-testid="laboratorio-form">
      {isEdit && <input type="hidden" name="id" value={laboratorio!.id} />}

      <div>
        <label htmlFor="nome" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Nome *
        </label>
        <input
          id="nome"
          name="nome"
          defaultValue={laboratorio?.nome ?? ""}
          required
          placeholder="Ex.: Laboratório Central"
          className={inputCls(!!fieldError("nome"))}
          data-testid="laboratorio-input-nome"
        />
        {fieldError("nome") && (
          <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>
        )}
      </div>

      <div>
        <label htmlFor="cnpj" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          CNPJ
        </label>
        <input
          id="cnpj"
          name="cnpj"
          defaultValue={laboratorio?.cnpj ?? ""}
          placeholder="12.345.678/0001-90"
          className={inputCls(!!fieldError("cnpj"))}
          data-testid="laboratorio-input-cnpj"
        />
        {fieldError("cnpj") && (
          <p className="text-app-label text-status-block-text mt-1">{fieldError("cnpj")}</p>
        )}
      </div>

      <fieldset className="border border-subtle rounded-md p-4 space-y-3">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">Dono</legend>
        <div className="flex gap-4" role="radiogroup" aria-label="Tipo de dono">
          {LABORATORIO_TIPOS_DONO.map((tipo) => (
            <label key={tipo} className="flex items-center gap-1.5 text-app-body text-forest-ink cursor-pointer">
              <input
                type="radio"
                name="tipo_dono"
                value={tipo}
                checked={tipoDono === tipo}
                onChange={() => setTipoDono(tipo)}
                data-testid={`laboratorio-tipo-dono-${tipo}`}
              />
              {LABORATORIO_TIPO_DONO_LABEL[tipo]}
            </label>
          ))}
        </div>
        {tipoDono === "empreiteira" && (
          <div>
            <label htmlFor="empreiteira_id" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Empreiteira
            </label>
            <select
              id="empreiteira_id"
              name="empreiteira_id"
              defaultValue={laboratorio?.empreiteira_id ?? ""}
              className={inputCls(false)}
              data-testid="laboratorio-select-empreiteira"
            >
              <option value="">— não vinculada —</option>
              {empreiteiras.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nome}
                </option>
              ))}
            </select>
          </div>
        )}
      </fieldset>

      <fieldset className="border border-subtle rounded-md p-4 space-y-4">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">Localização</legend>
        <div>
          <label htmlFor="endereco" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            Endereço
          </label>
          <input id="endereco" name="endereco" defaultValue={laboratorio?.endereco ?? ""} className={inputCls(false)} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="municipio" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Município
            </label>
            <input id="municipio" name="municipio" defaultValue={laboratorio?.municipio ?? ""} className={inputCls(false)} />
          </div>
          <div>
            <label htmlFor="uf" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              UF
            </label>
            <input id="uf" name="uf" maxLength={2} defaultValue={laboratorio?.uf ?? ""} className={inputCls(false)} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="latitude" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Latitude
            </label>
            <input
              id="latitude"
              name="latitude"
              inputMode="decimal"
              defaultValue={laboratorio?.latitude ?? ""}
              className={inputCls(!!fieldError("latitude"))}
              data-testid="laboratorio-input-latitude"
            />
            {fieldError("latitude") && (
              <p className="text-app-label text-status-block-text mt-1">{fieldError("latitude")}</p>
            )}
          </div>
          <div>
            <label htmlFor="longitude" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Longitude
            </label>
            <input
              id="longitude"
              name="longitude"
              inputMode="decimal"
              defaultValue={laboratorio?.longitude ?? ""}
              className={inputCls(!!fieldError("longitude"))}
              data-testid="laboratorio-input-longitude"
            />
            {fieldError("longitude") && (
              <p className="text-app-label text-status-block-text mt-1">{fieldError("longitude")}</p>
            )}
          </div>
        </div>
        <MapsLinkInput
          onResolved={(lat, lng) => {
            const latEl = document.querySelector('[name="latitude"]') as HTMLInputElement | null;
            const lngEl = document.querySelector('[name="longitude"]') as HTMLInputElement | null;
            if (latEl) latEl.value = String(lat);
            if (lngEl) lngEl.value = String(lng);
          }}
        />
      </fieldset>

      <fieldset className="border border-subtle rounded-md p-4 space-y-4">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">Contato</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="contato_nome" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Nome do contato
            </label>
            <input id="contato_nome" name="contato_nome" defaultValue={laboratorio?.contato_nome ?? ""} className={inputCls(false)} />
          </div>
          <div>
            <label htmlFor="contato_tel" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
              Telefone
            </label>
            <input id="contato_tel" name="contato_tel" defaultValue={laboratorio?.contato_tel ?? ""} className={inputCls(false)} />
          </div>
        </div>
        <div>
          <label htmlFor="contato_email" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
            E-mail
          </label>
          <input id="contato_email" name="contato_email" type="email" defaultValue={laboratorio?.contato_email ?? ""} className={inputCls(!!fieldError("contato_email"))} />
          {fieldError("contato_email") && (
            <p className="text-app-label text-status-block-text mt-1">{fieldError("contato_email")}</p>
          )}
        </div>
      </fieldset>

      <fieldset className="border border-subtle rounded-md p-4 space-y-3">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">
          Ensaios realizados (capacidades declaradas)
        </legend>
        {Object.entries(CATALOGO_POR_FAMILIA).map(([familia, entries]) => (
          <div key={familia}>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-lichen mb-1.5">
              {ENSAIO_FAMILIA_LABEL[familia as keyof typeof ENSAIO_FAMILIA_LABEL] ?? familia}
            </p>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {entries.map((entry) => (
                <label key={entry.tipo_slug} className="flex items-center gap-1.5 text-app-body text-forest-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={tiposSelecionados.has(entry.tipo_slug)}
                    onChange={() => toggleTipo(entry.tipo_slug)}
                    data-testid={`laboratorio-tipo-${entry.tipo_slug}`}
                  />
                  {entry.label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>

      <label className="flex items-center gap-2 text-app-body text-forest-ink">
        <input type="checkbox" name="ativo" defaultChecked={laboratorio?.ativo ?? true} />
        Ativo
      </label>

      {state && !state.ok && state.error && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="laboratorio-form-error">
          {state.error}
        </p>
      )}

      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="laboratorio-btn-salvar"
        >
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : isEdit ? "Atualizar" : "Cadastrar"}
        </button>
        <button
          type="button"
          onClick={() => router.push("/laboratorios")}
          className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
