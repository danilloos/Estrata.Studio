"use client";

/**
 * useBuscaCnpj — lookup de CNPJ compartilhado entre FornecedorFormPanel,
 * UsinaFormPanel e EmpreiteiraFormPanel (T-48 — achado `/code-audit`
 * 2026-08-11: ~200 linhas quase idênticas reimplementadas 3x, já com drift
 * entre os painéis).
 *
 * Cobre o núcleo comum (fetch, auto-preenchimento via DOM, alerta de
 * situação cadastral não-ATIVA) e expõe `onData` para a lógica específica
 * de cada entidade — que não é cosmética, é ligada aos campos que só
 * aquela entidade tem:
 *   - Fornecedor: nenhuma (usa só o núcleo).
 *   - Empreiteira: sugere `contato_tel` a partir de `ddd_telefone_1`.
 *   - Usina: encadeia um 2º lookup de CEP → latitude/longitude (mapa de calor).
 */

import { useState, useCallback } from "react";
import type { CnpjResponse } from "@/lib/brasilapi/types";
import { reduzirDadosBrasilapi } from "@/lib/domain/brasilapi";

export interface UseBuscaCnpjOptions {
  /** CNPJ inicial (edição de registro existente). */
  initialCnpj?: string;
  /**
   * Frase para o alerta de situação cadastral não-ATIVA, com artigo/gênero
   * já resolvidos pelo caller (ex.: "deste fornecedor", "desta usina").
   */
  entidadeLabel: string;
  /**
   * Lógica de auto-preenchimento específica da entidade, chamada depois do
   * núcleo comum (razão social, nome fantasia, situação, CNAE, endereço).
   * Recebe o `setVal` do DOM para reusar o mesmo padrão de preenchimento.
   */
  onData?: (
    data: CnpjResponse,
    setVal: (name: string, val: string) => void
  ) => void | Promise<void>;
}

export function useBuscaCnpj({
  initialCnpj = "",
  entidadeLabel,
  onData,
}: UseBuscaCnpjOptions) {
  const [cnpjInput, setCnpjInput] = useState(initialCnpj);
  const [buscando, setBuscando] = useState(false);
  const [buscaErro, setBuscaErro] = useState<string | null>(null);
  const [buscaAlerta, setBuscaAlerta] = useState<string | null>(null);
  const [dadosSnap, setDadosSnap] = useState("");

  const setVal = useCallback((name: string, val: string) => {
    const el = document.querySelector(`[name="${name}"]`) as HTMLInputElement | null;
    if (el) el.value = val;
  }, []);

  const handleBuscarCnpj = useCallback(async () => {
    const cnpjLimpo = cnpjInput.replace(/\D/g, "");
    if (cnpjLimpo.length !== 14) {
      setBuscaErro("Digite um CNPJ com 14 dígitos.");
      return;
    }
    setBuscando(true);
    setBuscaErro(null);
    setBuscaAlerta(null);
    try {
      const resp = await fetch(`/api/brasilapi/cnpj/${cnpjLimpo}`);
      const json = await resp.json();
      if (!json.ok) {
        setBuscaErro(json.mensagem ?? "Erro ao buscar CNPJ.");
        return;
      }
      const data = json.data as CnpjResponse;
      // T-260 (D16): só os campos que o app grava; sócios e contato nunca saem do navegador.
      setDadosSnap(JSON.stringify(reduzirDadosBrasilapi(data)));

      setVal("razao_social", data.razao_social);
      setVal("nome_fantasia", data.nome_fantasia);
      setVal("situacao_cadastral", data.descricao_situacao_cadastral);
      setVal("cnae_descricao", data.cnae_fiscal_descricao);
      // Payload cnpj/v1 é FLAT (T-62): municipio/uf/cep na raiz.
      setVal("municipio", data.municipio);
      setVal("uf", data.uf);
      setVal("cep", data.cep);

      const nomeEl = document.querySelector('[name="nome"]') as HTMLInputElement | null;
      if (nomeEl && !nomeEl.value) {
        nomeEl.value = data.nome_fantasia || data.razao_social;
      }

      if (onData) {
        await onData(data, setVal);
      }

      if (data.descricao_situacao_cadastral.toUpperCase() !== "ATIVA") {
        setBuscaAlerta(
          `Situação cadastral: ${data.descricao_situacao_cadastral}. ` +
            `Verifique a regularidade ${entidadeLabel} antes de utilizá-lo em contratos.`
        );
      }
    } catch {
      setBuscaErro("Falha de rede ao buscar CNPJ. Tente novamente.");
    } finally {
      setBuscando(false);
    }
  }, [cnpjInput, entidadeLabel, onData, setVal]);

  return {
    cnpjInput,
    setCnpjInput,
    buscando,
    buscaErro,
    buscaAlerta,
    dadosSnap,
    handleBuscarCnpj,
  };
}
