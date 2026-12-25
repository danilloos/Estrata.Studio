"use client";

/**
 * UsinaFormPanel — form de cadastro de usina (T-BrasilAPI).
 *
 * Espelha FornecedorFormPanel com 2 diferenças:
 *   1. Lookup CNPJ também busca CEP → latitude/longitude (para o mapa de calor)
 *   2. Não tem toggle de situação (ativo default true)
 *
 * T-250: a usina é do cliente e atende várias obras; tem `codigo` (3 a 6
 * letras/números, único no cliente) sugerido a partir do nome.
 */

import { useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import {
  createUsinaAction,
  updateUsinaAction,
  type UsinaActionState,
} from "./actions";
import type { CepResponse } from "@/lib/brasilapi/types";
import type { UsinaListRow } from "@/lib/usina/schema";
import { normalizarCodigoUsina, sugerirCodigoUsina } from "@/lib/domain/usina/codigo";
import { sugerirCodigoUsinaAction } from "@/lib/usina/actions";
import { useBuscaCnpj } from "@/lib/hooks/useBuscaCnpj";
import type { MembroObraOption } from "@/lib/tarefa/schema";
import { MapsLinkInput } from "@/components/mapas/MapsLinkInput";

import { inputCls } from "@/components/ui/inputCls";
export interface UsinaFormPanelProps {
  usina?: UsinaListRow;
  /** Membros da obra pro select de técnico responsável (funil control-usina). */
  membros?: MembroObraOption[];
}


export function UsinaFormPanel({ usina, membros = [] }: UsinaFormPanelProps) {
  const router = useRouter();
  const isEdit = !!usina;

  const {
    cnpjInput,
    setCnpjInput,
    buscando,
    buscaErro,
    buscaAlerta,
    dadosSnap,
    handleBuscarCnpj,
  } = useBuscaCnpj({
    initialCnpj: usina?.cnpj ?? "",
    entidadeLabel: "desta usina",
    onData: async (data, setVal) => {
      // Encadeia lookup de CEP → latitude/longitude, para o mapa de calor.
      // Payload cnpj/v1 é FLAT (T-62): cep na raiz.
      if (!data.cep) return;
      try {
        const cepResp = await fetch(
          `/api/brasilapi/cep/${data.cep.replace(/\D/g, "")}`
        );
        const cepJson = await cepResp.json();
        if (cepJson.ok) {
          const cepData = cepJson.data as CepResponse;
          if (cepData.location?.coordinates) {
            setVal("latitude", cepData.location.coordinates.latitude);
            setVal("longitude", cepData.location.coordinates.longitude);
          }
        }
      } catch {
        // CEP falhou — não crítico, lat/lng ficam vazios
      }
    },
  });

  // T-61.3 (padrão NfeFormPanel): useActionState não existe no React 18 —
  // state + pending via useState, action chamada direto no submit.
  const [state, setState] = useState<UsinaActionState>(null);
  const [pending, setPending] = useState(false);
  const [codigo, setCodigo] = useState(usina?.codigo ?? "");

  const fieldError = (field: string): string | undefined => {
    if (state && !state.ok && state.fieldErrors) return state.fieldErrors[field];
    return undefined;
  };

  // T-61.3: redirect pós-sucesso NO HANDLER (era side-effect durante o
  // render — router.push em render é bug latente).
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setPending(true);
    void (async () => {
      try {
        const action = isEdit ? updateUsinaAction : createUsinaAction;
        const result = await action(null, fd);
        setState(result);
        if (result?.ok) {
          router.push("/usinas");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5 max-w-2xl" data-testid="usina-form">
      {isEdit && <input type="hidden" name="id" value={usina!.id} />}
      <input type="hidden" name="dados_brasilapi" value={dadosSnap} />

      <div>
        <label htmlFor="nome" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Nome *
        </label>
        <input id="nome" name="nome" defaultValue={usina?.nome ?? ""} required
          onBlur={(e) => {
            // T-250: sugere o código a partir do nome; nunca sobrescreve o que já há.
            // T-250 fatia 3b: o código é único no sistema; o banco troca por um livre se o local estiver ocupado.
            if (codigo) return;
            const local = sugerirCodigoUsina(e.currentTarget.value);
            setCodigo(local);
            if (local) {
              void sugerirCodigoUsinaAction(local)
                .then((livre) => {
                  if (livre) setCodigo((atual) => (atual === local ? livre : atual));
                })
                .catch(() => undefined);
            }
          }}
          className={inputCls(!!fieldError("nome"))} data-testid="usina-input-nome" />
        {fieldError("nome") && <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>}
      </div>

      <div>
        <label htmlFor="codigo" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Código {isEdit ? "" : "*"}
        </label>
        <input id="codigo" name="codigo" value={codigo} maxLength={6}
          onChange={(e) => setCodigo(normalizarCodigoUsina(e.target.value))}
          placeholder="3 a 6 letras ou números"
          className={inputCls(!!fieldError("codigo"))} data-testid="usina-input-codigo" />
        <p className="text-app-label text-lichen mt-1">
          Identifica a usina nos lotes e cargas. Único no sistema; sugerido a partir do nome.
        </p>
        {fieldError("codigo") && <p className="text-app-label text-status-block-text mt-1">{fieldError("codigo")}</p>}
      </div>

      <div>
        <label htmlFor="cnpj" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          CNPJ
        </label>
        <div className="flex gap-2">
          <input id="cnpj" name="cnpj" value={cnpjInput}
            onChange={(e) => setCnpjInput(e.target.value)}
            placeholder="12.345.678/0001-90"
            className={inputCls(!!fieldError("cnpj"))} data-testid="usina-input-cnpj" />
          <button type="button" onClick={handleBuscarCnpj} disabled={buscando}
            className="px-4 py-2 bg-section-overview text-forest-ink rounded-md font-semibold text-app-body whitespace-nowrap hover:brightness-95 disabled:opacity-50 transition-colors"
            data-testid="usina-btn-buscar-cnpj">
            {buscando ? "Buscando…" : "Buscar na Receita"}
          </button>
        </div>
        {fieldError("cnpj") && <p className="text-app-label text-status-block-text mt-1">{fieldError("cnpj")}</p>}
        {buscaErro && <p className="text-app-label text-status-block-text mt-1" data-testid="usina-busca-erro">{buscaErro}</p>}
        {buscaAlerta && (
          <p className="text-app-label text-status-warn-text mt-2 p-2 bg-status-warn-bg rounded border border-status-warn-dot"
            data-testid="usina-situacao-alerta">⚠️ {buscaAlerta}</p>
        )}
      </div>

      <MapsLinkInput
        onResolved={(lat, lng) => {
          const latEl = document.querySelector('[name="latitude"]') as HTMLInputElement | null;
          const lngEl = document.querySelector('[name="longitude"]') as HTMLInputElement | null;
          if (latEl) latEl.value = String(lat);
          if (lngEl) lngEl.value = String(lng);
        }}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="razao_social" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Razão social</label>
          <input id="razao_social" name="razao_social" defaultValue={usina?.razao_social ?? ""} className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="nome_fantasia" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Nome fantasia</label>
          <input id="nome_fantasia" name="nome_fantasia" className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="situacao_cadastral" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Situação cadastral</label>
          <input id="situacao_cadastral" name="situacao_cadastral" defaultValue={usina?.situacao_cadastral ?? ""} readOnly className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="municipio" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Município</label>
          <input id="municipio" name="municipio" defaultValue={usina?.municipio ?? ""} readOnly className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="uf" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">UF</label>
          <input id="uf" name="uf" defaultValue={usina?.uf ?? ""} readOnly className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="cep" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">CEP</label>
          <input id="cep" name="cep" readOnly className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="latitude" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Latitude</label>
          <input id="latitude" name="latitude" readOnly className={inputCls(false)} data-testid="usina-input-latitude" />
        </div>
        <div>
          <label htmlFor="longitude" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Longitude</label>
          <input id="longitude" name="longitude" readOnly className={inputCls(false)} data-testid="usina-input-longitude" />
        </div>
      </div>

      <div>
        <label htmlFor="cnae_descricao" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Atividade (CNAE)</label>
        <input id="cnae_descricao" name="cnae_descricao" readOnly className={inputCls(false)} />
      </div>

      <div>
        <label htmlFor="tecnico_responsavel_id" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">
          Técnico responsável
        </label>
        <select
          id="tecnico_responsavel_id"
          name="tecnico_responsavel_id"
          defaultValue={usina?.tecnico_responsavel_id ?? ""}
          className={inputCls(!!fieldError("tecnico_responsavel_id"))}
          data-testid="usina-select-tecnico"
        >
          <option value="">Sem técnico designado</option>
          {membros.map((m) => (
            <option key={m.user_id} value={m.user_id}>
              {m.nome} ({m.role})
            </option>
          ))}
        </select>
        <p className="text-app-label text-lichen mt-1">
          Recebe o card automático quando um lote desta usina é liberado (funil control-usina).
        </p>
        {fieldError("tecnico_responsavel_id") && (
          <p className="text-app-label text-status-block-text mt-1">{fieldError("tecnico_responsavel_id")}</p>
        )}
      </div>

      <label className="flex items-center gap-2">
        <input type="checkbox" name="ativo" defaultChecked={usina?.ativo ?? true} className="rounded" />
        <span className="text-app-body text-forest-ink">Ativa</span>
      </label>

      {state && !state.ok && state.error && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="usina-form-error">{state.error}</p>
      )}

      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={pending}
          className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="usina-btn-salvar">
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : isEdit ? "Atualizar" : "Cadastrar"}
        </button>
        <button type="button" onClick={() => router.push("/usinas")}
          className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors">
          Cancelar
        </button>
      </div>
    </form>
  );
}
