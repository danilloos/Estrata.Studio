/**
 * Route handler `/api/jazidas/export` (Fase 5).
 *
 * Download do export canônico `origens-destinos-jazida.xlsx` (10 colunas,
 * Instruções BD GPV §13.1) — o artefato que alimenta o estrata.studio.
 * Padrão de auth do `/api/fichas/[id]/export` (T-40.C): API route retorna
 * 401 explícito (sem redirect) para `<a href>` download links.
 */

import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { createServerClient } from "@/lib/supabase-server";
import { buildOrigensDestinosExportRows } from "@/lib/jazida/queries";
import { buildOrigensDestinosXlsx } from "@/lib/jazida/export";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";
import { hojeLocal } from "@/lib/domain/format";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const CONTENT_TYPE =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export async function GET() {
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json(
      { error: "Não autenticado" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  // T-137: mesmo limite do export de fichas — mesma classe de custo
  // (geração de xlsx em processo, instância `free` do Render).
  if (estourouLimite(`jazidas-export:${user.id}`, 10, 60_000)) {
    return respostaRateLimit();
  }

  try {
    const rows = await buildOrigensDestinosExportRows();
    const buf = await buildOrigensDestinosXlsx(rows);
    const data = hojeLocal();
    return new Response(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": CONTENT_TYPE,
        "Content-Disposition": `attachment; filename="origens-destinos-jazida_exportacao_${data}.xlsx"`,
        "Content-Length": String(buf.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    logger.error({ err }, "[api/jazidas/export]");
    return NextResponse.json(
      { error: "Falha ao gerar o export." },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
