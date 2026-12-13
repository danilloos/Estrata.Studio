/**
 * `GET /api/malha/[projetoId]/export` — planilha xlsx da malha (T-169 f4).
 *
 * Leitura pela RLS: qualquer membro que enxerga a concessão exporta (spec
 * §T-169-Malha §9 — só a escrita é do admin). 401 explícito em vez de
 * redirect, padrão dos downloads por `<a href>` (/api/jazidas/export).
 */
import { NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { lerMarcosCompletos } from "@/lib/malha/queries";
import { gerarPlanilhaMalha } from "@/lib/malha/planilha_xlsx";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";
import { hojeLocal } from "@/lib/domain/format";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const semCache = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ projetoId: string }> }) {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401, headers: semCache });
  }

  // Mesma classe de custo dos outros exports (xlsx gerado em processo).
  if (estourouLimite(`malha-export:${user.id}`, 10, 60_000)) return respostaRateLimit();

  const { projetoId } = await params;
  if (!z.string().guid().safeParse(projetoId).success) {
    return NextResponse.json({ error: "Concessão inválida." }, { status: 400, headers: semCache });
  }

  try {
    const marcos = await lerMarcosCompletos(projetoId);
    if (!marcos) throw new Error("leitura da malha falhou");
    if (marcos.length === 0) {
      return NextResponse.json({ error: "Nenhum marco nesta concessão." }, { status: 404, headers: semCache });
    }
    const buf = await gerarPlanilhaMalha(marcos);
    const data = hojeLocal();
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": CONTENT_TYPE,
        "Content-Disposition": `attachment; filename="malha_${data}.xlsx"`,
        "Content-Length": String(buf.length),
        ...semCache,
      },
    });
  } catch (err) {
    logger.error({ err, projetoId }, "[api/malha/export]");
    return NextResponse.json({ error: "Falha ao gerar a planilha." }, { status: 500, headers: semCache });
  }
}
