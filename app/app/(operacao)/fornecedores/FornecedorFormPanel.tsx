"use client";

/**
 * FornecedorFormPanel — form de cadastro/atualização de fornecedor (T-BrasilAPI).
 *
 * **Lookup CNPJ:** ao digitar 14 dígitos e clicar em "Buscar na Receita", o
 * componente faz `fetch` ao nosso proxy `/api/brasilapi/cnpj/{cnpj}` que
 * retorna os dados cadastrais. Os campos são auto-preenchidos (razão social,
 * nome fantasia, situação, endereço). O snapshot completo é guardado num
 * hidden input `dados_brasilapi` para persistência (auditoria).
 *
 * **Validação situação:** se `descricao_situacao_cadastral !== 'ATIVA'`, mostra
 * um alerta (não bloqueia o submit — apenas informa o usuário).
 */

import { useState } from "react";
import { SalvarIcon } from "@/components/icons/acao";
import { useRouter } from "next/navigation";
import {
  createFornecedorAction,
  updateFornecedorAction,
  type FornecedorActionState,
} from "./actions";
import type { FornecedorListRow } from "@/lib/fornecedor/schema";
import { useBuscaCnpj } from "@/lib/hooks/useBuscaCnpj";

import { inputCls } from "@/components/ui/inputCls";
export interface FornecedorFormPanelProps {
  /** Quando definido, é edição; senão, é criação. */
  fornecedor?: FornecedorListRow;
  /** Administrador do cliente: vê a caixa de homologação (0275). Os demais nunca a mandam. */
  podeHomologar?: boolean;
}


export function FornecedorFormPanel({ fornecedor, podeHomologar = false }: FornecedorFormPanelProps) {
  const router = useRouter();
  const isEdit = !!fornecedor;

  const {
    cnpjInput,
    setCnpjInput,
    buscando,
    buscaErro,
    buscaAlerta,
    dadosSnap,
    handleBuscarCnpj,
  } = useBuscaCnpj({
    initialCnpj: fornecedor?.cnpj ?? "",
    entidadeLabel: "deste fornecedor",
  });

  // T-61.3 (padrão NfeFormPanel): useActionState não existe no React 18 —
  // state + pending via useState, action chamada direto no submit.
  const [state, setState] = useState<FornecedorActionState>(null);
  const [pending, setPending] = useState(false);

  // Helper: erro de campo (só existe quando !ok)
  const fieldError = (field: string): string | undefined => {
    if (state && !state.ok && state.fieldErrors) {
      return state.fieldErrors[field];
    }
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
        const action = isEdit ? updateFornecedorAction : createFornecedorAction;
        const result = await action(null, fd);
        setState(result);
        if (result?.ok) {
          router.push("/fornecedores");
          router.refresh();
        }
      } finally {
        setPending(false);
      }
    })();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5 max-w-2xl" data-testid="fornecedor-form">
      {isEdit && (
        <input type="hidden" name="id" value={fornecedor!.id} />
      )}
      <input type="hidden" name="dados_brasilapi" value={dadosSnap} />

      {/* Nome */}
      <div>
        <label htmlFor="nome" className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
          Nome *
        </label>
        <input
          id="nome"
          name="nome"
          defaultValue={fornecedor?.nome ?? ""}
          required
          className={inputCls(!!fieldError("nome"))}
          data-testid="fornecedor-input-nome"
        />
        {fieldError("nome") && (
          <p className="text-app-label text-status-block-text mt-1">{fieldError("nome")}</p>
        )}
      </div>

      {/* CNPJ + botão de busca */}
      <div>
        <label htmlFor="cnpj" className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
          CNPJ
        </label>
        <div className="flex gap-2">
          <input
            id="cnpj"
            name="cnpj"
            value={cnpjInput}
            onChange={(e) => setCnpjInput(e.target.value)}
            placeholder="12.345.678/0001-90"
            className={inputCls(!!fieldError("cnpj"))}
            data-testid="fornecedor-input-cnpj"
          />
          <button
            type="button"
            onClick={handleBuscarCnpj}
            disabled={buscando}
            className="px-4 py-2 bg-section-overview text-forest-ink rounded-md font-semibold text-app-body whitespace-nowrap hover:brightness-95 disabled:opacity-50 transition-colors"
            data-testid="fornecedor-btn-buscar-cnpj"
          >
            {buscando ? "Buscando…" : "Buscar na Receita"}
          </button>
        </div>
        {fieldError("cnpj") && (
          <p className="text-app-label text-status-block-text mt-1">{fieldError("cnpj")}</p>
        )}
        {buscaErro && (
          <p className="text-app-label text-status-block-text mt-1" data-testid="fornecedor-busca-erro">
            {buscaErro}
          </p>
        )}
        {buscaAlerta && (
          <p
            className="text-app-label text-status-warn-text mt-2 p-2 bg-status-warn-bg rounded border border-status-warn-dot"
            data-testid="fornecedor-situacao-alerta"
          >
            ⚠️ {buscaAlerta}
          </p>
        )}
      </div>

      {/* Campos enriquecidos (preenchidos pelo lookup) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="razao_social" className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
            Razão social
          </label>
          <input
            id="razao_social"
            name="razao_social"
            defaultValue={fornecedor?.razao_social ?? ""}
            className={inputCls(false)}
            data-testid="fornecedor-input-razao"
          />
        </div>
        <div>
          <label htmlFor="nome_fantasia" className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
            Nome fantasia
          </label>
          <input
            id="nome_fantasia"
            name="nome_fantasia"
            defaultValue={""}
            className={inputCls(false)}
          />
        </div>
        <div>
          <label htmlFor="situacao_cadastral" className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
            Situação cadastral
          </label>
          <input
            id="situacao_cadastral"
            name="situacao_cadastral"
            defaultValue={fornecedor?.situacao_cadastral ?? ""}
            readOnly
            className={inputCls(false)}
            data-testid="fornecedor-input-situacao"
          />
        </div>
        <div>
          <label htmlFor="municipio" className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
            Município
          </label>
          <input
            id="municipio"
            name="municipio"
            defaultValue={fornecedor?.municipio ?? ""}
            readOnly
            className={inputCls(false)}
          />
        </div>
        <div>
          <label htmlFor="uf" className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
            UF
          </label>
          <input
            id="uf"
            name="uf"
            defaultValue={fornecedor?.uf ?? ""}
            readOnly
            className={inputCls(false)}
          />
        </div>
        <div>
          <label htmlFor="cep" className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
            CEP
          </label>
          <input
            id="cep"
            name="cep"
            defaultValue={""}
            readOnly
            className={inputCls(false)}
          />
        </div>
      </div>

      {/* CNAE (full width) */}
      <div>
        <label htmlFor="cnae_descricao" className="block font-sans font-semibold text-lichen text-[13px] mb-1.5">
          Atividade (CNAE)
        </label>
        <input
          id="cnae_descricao"
          name="cnae_descricao"
          defaultValue={""}
          readOnly
          className={inputCls(false)}
        />
      </div>

      {/* Ativo toggle */}
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          name="ativo"
          defaultChecked={fornecedor?.ativo ?? true}
          className="rounded"
        />
        <span className="text-app-body text-forest-ink">Ativo</span>
      </label>

      {podeHomologar && (
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="homologado_ligante"
            defaultChecked={fornecedor?.homologado_ligante ?? true}
            className="rounded"
            data-testid="fornecedor-input-homologado"
          />
          <span className="text-app-body text-forest-ink">Homologado para ligante e emulsão</span>
        </label>
      )}

      {/* Erro geral */}
      {state && !state.ok && state.error && (
        <p className="text-app-body text-status-block-text" role="alert" data-testid="fornecedor-form-error">
          {state.error}
        </p>
      )}

      {/* Actions */}
      <div className="flex gap-3 pt-2">
        <button
          type="submit"
          disabled={pending}
          className="btn btn-fill btn-sm inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
          data-testid="fornecedor-btn-salvar"
        >
          <SalvarIcon width={20} height={20} />
          {pending ? "Salvando…" : isEdit ? "Atualizar" : "Cadastrar"}
        </button>
        <button
          type="button"
          onClick={() => router.push("/fornecedores")}
          className="px-5 py-2.5 border border-subtle text-forest-ink rounded-md font-semibold text-app-body hover:bg-parchment/50 transition-colors"
        >
          Cancelar
        </button>
      </div>
    </form>
  );
}
