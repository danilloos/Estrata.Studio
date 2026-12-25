"use client";

/**
 * EmpreiteiraFormPanel — form de cadastro de empreiteira (T-BrasilAPI).
 * Espelha FornecedorFormPanel com campos de contato extras.
 */

import { useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import {
  createEmpreiteiraAction,
  updateEmpreiteiraAction,
  type EmpreiteiraActionState,
} from "./actions";
import type { EmpreiteiraListRow } from "@/lib/empreiteira/schema";
import { useBuscaCnpj } from "@/lib/hooks/useBuscaCnpj";

import { inputCls } from "@/components/ui/inputCls";
export interface EmpreiteiraFormPanelProps {
  empreiteira?: EmpreiteiraListRow;
}


export function EmpreiteiraFormPanel({ empreiteira }: EmpreiteiraFormPanelProps) {
  const router = useRouter();
  const isEdit = !!empreiteira;

  const {
    cnpjInput,
    setCnpjInput,
    buscando,
    buscaErro,
    buscaAlerta,
    dadosSnap,
    handleBuscarCnpj,
  } = useBuscaCnpj({
    initialCnpj: empreiteira?.cnpj ?? "",
    entidadeLabel: "desta empreiteira",
    onData: (data, setVal) => {
      // Sugere contato (telefone) se empreiteira não tem
      const telEl = document.querySelector('[name="contato_tel"]') as HTMLInputElement | null;
      if (telEl && !telEl.value && data.ddd_telefone_1) {
        setVal("contato_tel", data.ddd_telefone_1);
      }
    },
  });

  // T-61.3 (padrão NfeFormPanel): useActionState não existe no React 18 —
  // state + pending via useState, action chamada direto no submit.
  const [state, setState] = useState<EmpreiteiraActionState>(null);
  const [pending, setPending] = useState(false);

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
        const action = isEdit ? updateEmpreiteiraAction : createEmpreiteiraAction;
        const result = await action(null, fd);
        setState(result);
        if (result?.ok) {
          router.push("/empreiteiras");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5 max-w-2xl" data-testid="empreiteira-form">
      {isEdit && <input type="hidden" name="id" value={empreiteira!.id} />}
      <input type="hidden" name="dados_brasilapi" value={dadosSnap} />

      <div>
        <label htmlFor="nome" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Nome *</label>
        <input id="nome" name="nome" defaultValue={empreiteira?.nome ?? ""} required
          className={inputCls(!!fieldError("nome"))} data-testid="empreiteira-input-nome" />
        {fieldError("nome") && <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>}
      </div>

      <div>
        <label htmlFor="cnpj" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">CNPJ</label>
        <div className="flex gap-2">
          <input id="cnpj" name="cnpj" value={cnpjInput}
            onChange={(e) => setCnpjInput(e.target.value)}
            placeholder="12.345.678/0001-90"
            className={inputCls(!!fieldError("cnpj"))} data-testid="empreiteira-input-cnpj" />
          <button type="button" onClick={handleBuscarCnpj} disabled={buscando}
            className="px-4 py-2 bg-section-overview text-forest-ink rounded-md font-semibold text-app-body whitespace-nowrap hover:brightness-95 disabled:opacity-50 transition-colors"
            data-testid="empreiteira-btn-buscar-cnpj">
            {buscando ? "Buscando…" : "Buscar na Receita"}
          </button>
        </div>
        {fieldError("cnpj") && <p className="text-app-label text-status-block-text mt-1">{fieldError("cnpj")}</p>}
        {buscaErro && <p className="text-app-label text-status-block-text mt-1" data-testid="empreiteira-busca-erro">{buscaErro}</p>}
        {buscaAlerta && (
          <p className="text-app-label text-status-warn-text mt-2 p-2 bg-status-warn-bg rounded border border-status-warn-dot"
            data-testid="empreiteira-situacao-alerta">⚠️ {buscaAlerta}</p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="razao_social" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Razão social</label>
          <input id="razao_social" name="razao_social" defaultValue={empreiteira?.razao_social ?? ""} className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="nome_fantasia" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Nome fantasia</label>
          <input id="nome_fantasia" name="nome_fantasia" className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="situacao_cadastral" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Situação cadastral</label>
          <input id="situacao_cadastral" name="situacao_cadastral" defaultValue={empreiteira?.situacao_cadastral ?? ""} readOnly className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="municipio" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Município</label>
          <input id="municipio" name="municipio" defaultValue={empreiteira?.municipio ?? ""} readOnly className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="uf" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">UF</label>
          <input id="uf" name="uf" defaultValue={empreiteira?.uf ?? ""} readOnly className={inputCls(false)} />
        </div>
        <div>
          <label htmlFor="cep" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">CEP</label>
          <input id="cep" name="cep" readOnly className={inputCls(false)} />
        </div>
      </div>

      {/* Contato (campos específicos da empreiteira) */}
      <fieldset className="border border-subtle rounded-md p-4 space-y-4">
        <legend className="font-sans font-semibold text-forest-ink text-sm px-2">Contato</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="contato_nome" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Nome do contato</label>
            <input id="contato_nome" name="contato_nome" defaultValue={empreiteira?.contato_nome ?? ""} className={inputCls(false)} />
          </div>
          <div>
            <label htmlFor="contato_tel" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Telefone</label>
            <input id="contato_tel" name="contato_tel" defaultValue={empreiteira?.contato_tel ?? ""} className={inputCls(false)} />
          </div>
        </div>
        <div>
          <label htmlFor="contato_email" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">E-mail</label>
          <input id="contato_email" name="contato_email" type="email" className={inputCls(!!fieldError("contato_email"))} />
          {fieldError("contato_email") && <p className="text-app-label text-status-block-text mt-1">{fieldError("contato_email")}</p>}
        </div>
      </fieldset>

      <div>
        <label htmlFor="cnae_descricao" className="block font-sans font-semibold text-lichen text-[11px] uppercase tracking-wide mb-1.5">Atividade (CNAE)</label>
        <input id="cnae_descricao" name="cnae_descricao" readOnly className={inputCls(false)} />
      </div>

      {state && !state.ok && state.error && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="empreiteira-form-error">{state.error}</p>
      )}

      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={pending} className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="empreiteira-btn-salvar">
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : isEdit ? "Atualizar" : "Cadastrar"}
        </button>
        <button type="button" onClick={() => router.push("/empreiteiras")}
          className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors">
          Cancelar
        </button>
      </div>
    </form>
  );
}
