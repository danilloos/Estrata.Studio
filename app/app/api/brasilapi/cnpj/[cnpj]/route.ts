/**
 * Route handler `/api/brasilapi/cnpj/[cnpj]` (T-BrasilAPI).
 *
 * Proxy server-side para o client `fetchCnpj`. O browser chama nossa API
 * (mesmo domínio, sem CORS) que chama a BrasilAPI com cache de 24h.
 *
 * Retorna JSON estruturado:
 *   - 200: { ok: true, data: campos reduzidos (T260b) }
 *   - 401: sem sessão ativa
 *   - 4xx/5xx: { ok: false, erro: BrasilApiErro, mensagem: string }
 *
 * Auth: exige sessão ativa (T-43). `middleware.ts` isenta todo o prefixo
 * `/api` do gate de auth — sem essa checagem aqui, qualquer visitante não
 * autenticado usa este domínio como proxy gratuito da BrasilAPI (achado
 * `/code-audit` 2026-08-11, ver Handoff.md T-43).
 */

import { NextRequest, NextResponse } from "next/server";
import { fetchCnpj, normalizarCnpj, isCnpjValido } from "@/lib/brasilapi/client";
import { createServerClient } from "@/lib/supabase-server";
import type { BrasilApiErroResult } from "@/lib/brasilapi/types";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";
import { reduzirDadosBrasilapi } from "@/lib/domain/brasilapi";

/**
 * T260b (DECISÃO-87 D16): o navegador recebe só os campos que o app grava + o que a tela lê além deles
 * (`ddd_telefone_1`, telefone da empresa que a empreiteira sugere como contato). Sócios (QSA), e-mail e
 * demais campos da Receita não saem do servidor; e a resposta não fica em cache no navegador.
 */
const CAMPOS_SO_NA_TELA = ["ddd_telefone_1"] as const;

function paraNavegador(data: object): Record<string, unknown> {
  const extra = Object.fromEntries(
    CAMPOS_SO_NA_TELA.filter((k) => k in data).map((k) => [k, (data as Record<string, unknown>)[k]])
  );
  return { ...reduzirDadosBrasilapi(data), ...extra };
}

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, props: { params: Promise<{ cnpj: string }> }) {
  const params = await props.params;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      {
        ok: false,
        erro: "nao_autenticado",
        mensagem: "Não autenticado.",
      } satisfies { ok: false } & BrasilApiErroResult,
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  // T-137: mesmo racional do proxy de CEP — cota compartilhada com terceiro.
  if (estourouLimite(`brasilapi-cnpj:${user.id}`, 30, 60_000)) {
    return respostaRateLimit();
  }

  const { cnpj } = params;
  if (!cnpj || !isCnpjValido(cnpj)) {
    return NextResponse.json(
      {
        ok: false,
        erro: "nao_encontrado",
        mensagem: `CNPJ inválido. Use 14 dígitos (recebido: "${cnpj ?? "(vazio)"}").`,
      } satisfies { ok: false } & BrasilApiErroResult,
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const data = await fetchCnpj(cnpj);
    return NextResponse.json(
      { ok: true, data: paraNavegador(data) },
      { status: 200, headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    const erro =
      err && typeof err === "object" && "erro" in err
        ? (err as BrasilApiErroResult)
        : {
            erro: "indisponivel" as const,
            mensagem: "Erro inesperado ao consultar BrasilAPI.",
          };

    const status =
      erro.erro === "nao_encontrado"
        ? 404
        : erro.erro === "rate_limit"
        ? 429
        : erro.erro === "timeout"
        ? 504
        : 502;

    return NextResponse.json(
      { ok: false, ...erro } satisfies { ok: false } & BrasilApiErroResult,
      { status, headers: { "Cache-Control": "no-store" } }
    );
  }
}
