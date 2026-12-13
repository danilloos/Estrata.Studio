/**
 * `GET /api/sondagens/[id]/resumo` — leitura do balão do furo nos mapas (DECISÃO-128, T-281).
 *
 * GET e não server action: ações rodam em fila por cliente e travariam ao varrer o mapa;
 * o GET pode ser cancelado (`AbortController`) e cacheado pelo navegador. Pelo client da
 * sessão do usuário: o RLS decide o que ele vê (furo invisível = 404). Nunca o client admin.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { carregarResumoFuro } from "@/lib/sondagem/resumo_queries";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Varrer o mapa dispara muitas leituras (150 ms de espera no cliente + cache por furo). */
const LIMITE_POR_MINUTO = 120;
const SEM_CACHE = { "Cache-Control": "no-store" };
const ID_SCHEMA = z.string().guid();

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const idValido = ID_SCHEMA.safeParse(id);
  if (!idValido.success) {
    return NextResponse.json({ error: "Identificador inválido" }, { status: 400, headers: SEM_CACHE });
  }

  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401, headers: SEM_CACHE });
  }
  if (estourouLimite(`sondagem-resumo:${user.id}`, LIMITE_POR_MINUTO, 60_000)) {
    return respostaRateLimit();
  }

  try {
    const resumo = await carregarResumoFuro(idValido.data);
    if (!resumo) {
      return NextResponse.json({ error: "Sondagem não encontrada" }, { status: 404, headers: SEM_CACHE });
    }
    return NextResponse.json(resumo, { status: 200, headers: { "Cache-Control": "private, max-age=60" } });
  } catch (err) {
    logger.error({ err }, "[api.sondagens.resumo]");
    return NextResponse.json({ error: "Não foi possível carregar o resumo" }, { status: 500, headers: SEM_CACHE });
  }
}
