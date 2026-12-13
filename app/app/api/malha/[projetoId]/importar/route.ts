/**
 * `POST /api/malha/[projetoId]/importar` — T-169 f3.
 *
 * Route handler e não server action porque a malha inteira (≈5 mil marcos)
 * passa do limite de 1 MB de corpo das server actions; o cliente manda lotes
 * de até 1000 marcos (spec §T-169-Malha §8). Autorização, validação e
 * gravação ficam em `lib/malha/importar.ts` — aqui só HTTP.
 */
import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { importarMarcos } from "@/lib/malha/importar";
import { lerJsonLimitado } from "@/lib/malha/corpo";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";
import { recusarOrigemInvalida } from "@/lib/http/origem";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** 1000 marcos com atributos e extras ficam bem abaixo disso. */
const MAX_BYTES_CORPO = 3 * 1024 * 1024;

const semCache = { "Cache-Control": "no-store" };

export async function POST(
  request: Request,
  { params }: { params: Promise<{ projetoId: string }> }
) {
  const origemInvalida = recusarOrigemInvalida(request);
  if (origemInvalida) return origemInvalida;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401, headers: semCache });
  }

  // 5 mil marcos = 5 lotes; 30/min deixa folga para reenvio sem abrir loop.
  if (estourouLimite(`malha-importar:${user.id}`, 30, 60_000)) {
    return respostaRateLimit();
  }

  // Teto por stream (T-214 C-12): Content-Length sozinho não pega upload chunked.
  const lido = await lerJsonLimitado(
    request,
    MAX_BYTES_CORPO,
    "Lote grande demais — envie no máximo 1000 marcos por vez."
  );
  if (!lido.ok) {
    return NextResponse.json({ error: lido.erro }, { status: lido.status, headers: semCache });
  }

  const { projetoId } = await params;
  const r = await importarMarcos(projetoId, lido.corpo);
  return r.ok
    ? NextResponse.json(
        { gravados: r.gravados, obrasRenomeadas: r.obrasRenomeadas, ...(r.aviso ? { aviso: r.aviso } : {}) },
        { headers: semCache }
      )
    : NextResponse.json({ error: r.erro }, { status: r.status, headers: semCache });
}
