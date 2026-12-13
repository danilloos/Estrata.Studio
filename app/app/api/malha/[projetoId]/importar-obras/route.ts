/**
 * `POST /api/malha/[projetoId]/importar-obras` — T-169 f6.
 *
 * Route handler e não server action pelo mesmo motivo do `importar`: um KMZ
 * PER chega a centenas de candidatas com `origem_per` — passa do limite de
 * 1 MB das actions. Autorização, validação e gravação ficam em
 * `lib/malha/importar_obras.ts` — aqui só HTTP.
 *
 * ATENÇÃO (diferente da malha): a gravação NÃO é idempotente — reenviar
 * duplica. Por isso o limite de rate é bem mais baixo.
 */
import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { importarObras } from "@/lib/malha/importar_obras";
import { lerJsonLimitado } from "@/lib/malha/corpo";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";
import { recusarOrigemInvalida } from "@/lib/http/origem";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BYTES_CORPO = 2 * 1024 * 1024;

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

  // Importar é raro e duplica se repetido — 6/min deixa folga para erro de
  // rede pontual sem facilitar o "clique-clique-clique".
  if (estourouLimite(`malha-importar-obras:${user.id}`, 6, 60_000)) {
    return respostaRateLimit();
  }

  // Teto por stream (T-214 C-12): Content-Length sozinho não pega upload chunked.
  const lido = await lerJsonLimitado(
    request,
    MAX_BYTES_CORPO,
    "Envio grande demais — importe um KMZ por vez."
  );
  if (!lido.ok) {
    return NextResponse.json({ error: lido.erro }, { status: lido.status, headers: semCache });
  }

  const { projetoId } = await params;
  const r = await importarObras(projetoId, lido.corpo);
  return r.ok
    ? NextResponse.json(
        { gravadas: r.gravadas, divididas: r.divididas, pedacos: r.pedacos, aviso: r.aviso },
        { headers: semCache }
      )
    : NextResponse.json({ error: r.erro }, { status: r.status, headers: semCache });
}
