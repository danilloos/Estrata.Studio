/**
 * Route handler `/api/brasilapi/cep/[cep]` (T-BrasilAPI).
 *
 * Proxy server-side para o client `fetchCep`. Mesma arquitetura do CNPJ,
 * incluindo a checagem de sessão (T-43, ver `cnpj/[cnpj]/route.ts`).
 */

import { NextRequest, NextResponse } from "next/server";
import { fetchCep, isCepValido } from "@/lib/brasilapi/client";
import { createServerClient } from "@/lib/supabase-server";
import type { BrasilApiErroResult } from "@/lib/brasilapi/types";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, props: { params: Promise<{ cep: string }> }) {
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

  // T-137: proxy pra terceiro com cota compartilhada — abuso sem limite
  // nosso queima a cota da BrasilAPI pro serviço inteiro, não só pro abusador.
  if (estourouLimite(`brasilapi-cep:${user.id}`, 30, 60_000)) {
    return respostaRateLimit();
  }

  const { cep } = params;
  if (!cep || !isCepValido(cep)) {
    return NextResponse.json(
      {
        ok: false,
        erro: "nao_encontrado",
        mensagem: `CEP inválido. Use 8 dígitos (recebido: "${cep ?? "(vazio)"}").`,
      } satisfies { ok: false } & BrasilApiErroResult,
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const data = await fetchCep(cep);
    return NextResponse.json(
      { ok: true, data },
      { status: 200, headers: { "Cache-Control": "private, max-age=3600" } }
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
