/**
 * `POST /api/sync/saida-fotos` (T-250 fatia 5, DECISÃO-83/L27) — 2ª etapa da saída feita sem internet:
 * as 2 fotos (termômetro e caminhão estampada) ficaram no IndexedDB e sobem depois da saída. A original
 * sem estampa que um aparelho com fila antiga ainda mande é ignorada (T-260, DECISÃO-87 D14).
 * Multipart (o `/api/sync` é JSON). Mesmo contrato de status do `/api/sync`: 200 resolvido, 400
 * permanente, 401 sessão, 403 permanente, 5xx transiente. Regra e permissão em `lib/carga/sync`.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "@/lib/zod";
import { estourouLimite } from "@/lib/rate-limit";
import { recusarOrigemInvalida } from "@/lib/http/origem";
import { contentLengthExcede } from "@/lib/http/corpo";
import { FOTO_MAX_BYTES } from "@/lib/caminhao/status";
import { createServerClient } from "@/lib/supabase-server";
import { lerFotoSaida } from "@/lib/carga/foto";
import { anexarFotosSaidaOffline } from "@/lib/carga/sync";
import type { FotoValidada } from "@/lib/carga/queries";
import type { SyncErrorResponse, SyncOkResponse } from "@/lib/offline/protocol";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// T-274 A-2: teto do corpo = 3 fotos (termômetro, caminhão estampada e a original que fila antiga ainda manda), cada uma até `FOTO_MAX_BYTES`.
const MAX_BYTES_CORPO = 3 * FOTO_MAX_BYTES;

function json(body: SyncOkResponse | SyncErrorResponse, status: number) {
  return NextResponse.json({ ...body, serverNow: new Date().toISOString() }, { status, headers: { "Cache-Control": "no-store" } });
}

async function lerFoto(fd: FormData, campo: string): Promise<FotoValidada | null> {
  return (await lerFotoSaida(fd, campo)).foto ?? null;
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
  const id = z.string().guid().safeParse(fd.get("saida_id"));
  const [termometro, caminhao] = await Promise.all([
    lerFoto(fd, "foto_termometro"),
    lerFoto(fd, "foto_caminhao"),
  ]);
  if (!id.success || !termometro || !caminhao) {
    return json({ ok: false, code: "validation", error: "Fotos da saída inválidas ou faltando (termômetro e caminhão com estampa)." }, 400);
  }
  const r = await anexarFotosSaidaOffline(id.data, { termometro, caminhao });
  return json(r.body, r.status);
}
