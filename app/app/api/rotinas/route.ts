/**
 * `GET /api/rotinas`: situação das rotinas que o próprio aplicativo roda de hora em hora (hoje, o aviso de prazo da NC,
 * migration 0238, o resumo semanal, 0243, e o prazo de guarda das cargas, 0256). Existe para um vigia de fora dar o alarme: rotina parada não avisa que parou.
 *
 * Anônima, como `/api/health`: devolve só `ok`, `parada` ou `com_falha`, sem contagem nem identificador. Separada do
 * health de propósito: rotina parada não pode tirar o site do ar. Cache de 60 s para a rota aberta não virar carga no banco.
 */
import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { adminSql } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TTL_MS = 60_000;
type Resultado = { status: 200 | 503; body: Record<string, unknown> };
let cache: { em: number; promessa: Promise<Resultado> } | null = null;

async function consultar(): Promise<Resultado> {
  try {
    const [linha] = await adminSql()`select public.rotinas_situacao() as r`;
    const r = (linha as { r: Record<string, string> }).r;
    const ok = Object.values(r).every((s) => s === "ok");
    return { status: ok ? 200 : 503, body: { ok, ...r } };
  } catch (err) {
    logger.error({ err }, "[rotinas] situação das rotinas indisponível");
    return { status: 503, body: { ok: false } };
  }
}

export async function GET() {
  const agora = Date.now();
  if (!cache || agora - cache.em >= TTL_MS) cache = { em: agora, promessa: consultar() };
  const { status, body } = await cache.promessa;
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
