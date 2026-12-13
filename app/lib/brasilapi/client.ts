/**
 * Client BrasilAPI — lookup de CNPJ e CEP server-side (T-BrasilAPI).
 *
 * Arquitetura: `fetch()` nativo do Node com cache Next.js (`revalidate: 86400`
 * = 24h). A BrasilAPI é pública e gratuita, sem API key. Dados cadastrais
 * mudam raramente — cache de 24h reduz latência e protege contra rate-limit.
 *
 * Os route handlers em `app/api/brasilapi/*` expõem este client para o
 * browser via proxy server-side (evita CORS e centraliza cache).
 *
 * Fonte: https://brasilapi.com.br/docs
 */

import "server-only";
import { unstable_cache } from "next/cache";
import { reduzirDadosBrasilapi } from "@/lib/domain/brasilapi";
import type {
  CnpjResponse,
  CepResponse,
  BrasilApiErro,
  BrasilApiErroResult,
} from "./types";

// ----------------------------------------------------------------------------
// Constantes
// ----------------------------------------------------------------------------

const BRASILAPI_BASE = "https://brasilapi.com.br/api";
const CACHE_REVALIDATE = 86400; // 24h em segundos
const TIMEOUT_MS = 10_000;

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

/** Remove não-dígitos: "12.345.678/0001-90" → "12345678000190". */
export function normalizarCnpj(cnpj: string): string {
  return cnpj.replace(/\D/g, "");
}

/** Remove não-dígitos: "01000-000" → "01000000". */
export function normalizarCep(cep: string): string {
  return cep.replace(/\D/g, "");
}

/** Valida CNPJ tem 14 dígitos. */
export function isCnpjValido(cnpj: string): boolean {
  return normalizarCnpj(cnpj).length === 14;
}

/** Valida CEP tem 8 dígitos. */
export function isCepValido(cep: string): boolean {
  return normalizarCep(cep).length === 8;
}

function erroResult(erro: BrasilApiErro, mensagem: string): BrasilApiErroResult {
  return { erro, mensagem };
}

// ----------------------------------------------------------------------------
// fetch com timeout
// ----------------------------------------------------------------------------

async function fetchComTimeout(url: string, semCacheHttp = false): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // CNPJ: sem cache HTTP do Next (ele guardaria a resposta inteira, com
    // sócios); o cache de 24 h fica no `unstable_cache` sobre a versão reduzida.
    return await fetch(
      url,
      semCacheHttp
        ? { signal: controller.signal, cache: "no-store" }
        : { signal: controller.signal, next: { revalidate: CACHE_REVALIDATE } }
    );
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw erroResult("timeout", "BrasilAPI demorou mais de 10s para responder.");
    }
    // Node 18+: abort vira TypeError "fetch failed" em alguns ambientes
    if (
      err instanceof Error &&
      (err.name === "AbortError" || /abort/i.test(err.message))
    ) {
      throw erroResult("timeout", "BrasilAPI demorou mais de 10s para responder.");
    }
    throw erroResult(
      "indisponivel",
      `Falha de rede ao contatar BrasilAPI: ${err instanceof Error ? err.message : String(err)}`
    );
  } finally {
    clearTimeout(timer);
  }
}

// ----------------------------------------------------------------------------
// API pública
// ----------------------------------------------------------------------------

/**
 * Busca dados cadastrais de um CNPJ na BrasilAPI.
 *
 * @param cnpj  CNPJ com ou sem formatação (12.345.678/0001-90 ou 12345678000190).
 * @returns     Dados cadastrais ou lança `BrasilApiErroResult` em caso de erro.
 *
 * Cache: 24h (dados cadastrais da Receita mudem raramente).
 */
export async function fetchCnpj(
  cnpj: string
): Promise<CnpjResponse> {
  const limpo = normalizarCnpj(cnpj);
  if (!isCnpjValido(limpo)) {
    throw erroResult("nao_encontrado", `CNPJ inválido: deve ter 14 dígitos.`);
  }
  // T-260 (LGPD D16, DECISÃO-97): o cache de 24 h guarda só os campos
  // permitidos + o telefone que a tela de empreiteira lê. Erro não é cacheado.
  return unstable_cache(() => buscarCnpjReduzido(limpo), ["brasilapi-cnpj", limpo], {
    revalidate: CACHE_REVALIDATE,
  })();
}

async function buscarCnpjReduzido(limpo: string): Promise<CnpjResponse> {
  const url = `${BRASILAPI_BASE}/cnpj/v1/${limpo}`;
  const resp = await fetchComTimeout(url, true);

  if (resp.status === 404) {
    throw erroResult("nao_encontrado", `CNPJ ${limpo} não encontrado na Receita Federal.`);
  }
  if (resp.status === 429) {
    throw erroResult("rate_limit", "BrasilAPI com rate-limit ativo. Tente novamente em alguns minutos.");
  }
  if (!resp.ok) {
    throw erroResult(
      "indisponivel",
      `BrasilAPI retornou HTTP ${resp.status}.`
    );
  }

  const bruto = (await resp.json()) as Record<string, unknown>;
  return {
    ...(reduzirDadosBrasilapi(bruto) ?? {}),
    ddd_telefone_1: bruto.ddd_telefone_1 ?? null,
  } as unknown as CnpjResponse;
}

/**
 * Busca endereço de um CEP na BrasilAPI (v2 — inclui lat/lng).
 *
 * @param cep  CEP com ou sem hífen ("01000-000" ou "01000000").
 * @returns    Dados do endereço ou lança `BrasilApiErroResult` em caso de erro.
 *
 * Cache: 24h (endereços são estáticos).
 */
export async function fetchCep(
  cep: string
): Promise<CepResponse> {
  const limpo = normalizarCep(cep);
  if (!isCepValido(limpo)) {
    throw erroResult("nao_encontrado", `CEP inválido: deve ter 8 dígitos.`);
  }

  const url = `${BRASILAPI_BASE}/cep/v2/${limpo}`;
  const resp = await fetchComTimeout(url);

  if (resp.status === 404) {
    throw erroResult("nao_encontrado", `CEP ${limpo} não encontrado.`);
  }
  if (resp.status === 429) {
    throw erroResult("rate_limit", "BrasilAPI com rate-limit ativo. Tente novamente em alguns minutos.");
  }
  if (!resp.ok) {
    throw erroResult(
      "indisponivel",
      `BrasilAPI retornou HTTP ${resp.status}.`
    );
  }

  return (await resp.json()) as CepResponse;
}
