/**
 * `POST /api/sync/descarga-fotos` (T-250 fatia 6, DECISÃO-90) — 2ª etapa da descarga feita sem internet: as
 * 2 fotos (leitura do termômetro e descarga ESTAMPADA; sem original, DECISÃO-87 D14) ficaram no IndexedDB e
 * sobem depois. Multipart (o `/api/sync` é JSON). Mesmo contrato de status do `/api/sync`. Regra e
 * permissão em `lib/descarga/sync`.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { estourouLimite } from "@/lib/rate-limit";
import { recusarOrigemInvalida } from "@/lib/http/origem";
import { contentLengthExcede } from "@/lib/http/corpo";
import { FOTO_MAX_BYTES } from "@/lib/caminhao/status";
import { createServerClient } from "@/lib/supabase-server";
import { lerFotoSaida } from "@/lib/carga/foto";
import { anexarFotosDescargaOffline } from "@/lib/descarga/sync";
import type { SyncErrorResponse, SyncOkResponse } from "@/lib/offline/protocol";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// T-274 A-2: teto do corpo = 2 fotos (termômetro e descarga), cada uma até `FOTO_MAX_BYTES`.
const MAX_BYTES_CORPO = 2 * FOTO_MAX_BYTES;

function json(body: SyncOkResponse | SyncErrorResponse, status: number) {
  return NextResponse.json({ ...body, serverNow: new Date().toISOString() }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: NextRequest) {
  const origemInvalida = recusarOrigemInvalida(req);
  if (origemInvalida) return origemInvalida;

  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return json({ ok: false, code: "unauthorized", error: "Não autenticado." }, 401);
  if (estourouLimite(`sync:${user.id}`, 120, 60_000)) {
    return json({ ok: false, code: "server_error", error: "Muitas requisições. Tente novamente em instantes." }, 429);
  }

  if (contentLengthExcede(req, MAX_BYTES_CORPO)) {
    // `bad_request` é permanente no client; 413 não adianta repetir.
    return json({ ok: false, code: "bad_request", error: "Envio grande demais." }, 413);
  }

  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return json({ ok: false, code: "bad_request", error: "Envio inválido." }, 400);
  }
  const id = z.string().guid().safeParse(fd.get("descarga_id"));
  const [termometro, descarga] = await Promise.all([lerFotoSaida(fd, "foto_termometro"), lerFotoSaida(fd, "foto_descarga")]);
  if (!id.success || !termometro.foto || !descarga.foto) {
    return json({ ok: false, code: "validation", error: "Fotos da descarga inválidas ou faltando (termômetro e descarga)." }, 400);
  }
  const r = await anexarFotosDescargaOffline(id.data, { termometro: termometro.foto, descarga: descarga.foto });
  return json(r.body, r.status);
}
