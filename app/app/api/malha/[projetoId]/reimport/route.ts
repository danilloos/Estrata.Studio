/**
 * `POST /api/malha/[projetoId]/reimport` — reimportação da planilha (T-169 f4).
 *
 * multipart/form-data: `arquivo` (.xlsx), e na confirmação `confirmar=1` +
 * `hash` da prévia. Regras e autorização em `lib/malha/reimport.ts`.
 */
import { NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { reimportarPlanilha } from "@/lib/malha/reimport";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";
import { recusarOrigemInvalida } from "@/lib/http/origem";
import { contentLengthExcede } from "@/lib/http/corpo";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** A planilha de 5 mil marcos de uma concessão tem < 1 MB. */
const MAX_BYTES_ARQUIVO = 10 * 1024 * 1024;
const semCache = { "Cache-Control": "no-store" };

export async function POST(request: Request, { params }: { params: Promise<{ projetoId: string }> }) {
  const origemInvalida = recusarOrigemInvalida(request);
  if (origemInvalida) return origemInvalida;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401, headers: semCache });
  }

  if (estourouLimite(`malha-reimport:${user.id}`, 10, 60_000)) return respostaRateLimit();

  // T-274 A-2: recusa pelo tamanho declarado antes de `formData()` carregar o upload na memória.
  if (contentLengthExcede(request, MAX_BYTES_ARQUIVO)) {
    return NextResponse.json({ error: "Planilha acima de 10 MB." }, { status: 413, headers: semCache });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Envie a planilha como formulário." }, { status: 400, headers: semCache });
  }

  const arquivo = form.get("arquivo");
  if (!(arquivo instanceof File)) {
    return NextResponse.json({ error: "Selecione a planilha .xlsx." }, { status: 400, headers: semCache });
  }
  if (arquivo.size > MAX_BYTES_ARQUIVO) {
    return NextResponse.json({ error: "Planilha acima de 10 MB." }, { status: 413, headers: semCache });
  }

  const { projetoId } = await params;
  const hash = form.get("hash");
  const r = await reimportarPlanilha(projetoId, Buffer.from(await arquivo.arrayBuffer()), {
    confirmar: form.get("confirmar") === "1",
    hash: typeof hash === "string" ? hash : undefined,
  });

  if (!r.ok) return NextResponse.json({ error: r.erro }, { status: r.status, headers: semCache });
  const { ok: _ok, ...corpo } = r;
  return NextResponse.json(corpo, { headers: semCache });
}
