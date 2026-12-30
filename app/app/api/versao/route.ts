/**
 * `GET /api/versao` — número de build do servidor (DECISÃO-230 B). A tela aberta compara com o dela e, se
 * mudou, mostra a faixa "Há uma versão nova". Anônima e sem banco: só devolve o carimbo do build.
 */
import { NextResponse } from "next/server";
import { getBuildNumber } from "@/lib/build-info";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ versao: getBuildNumber() }, { headers: { "Cache-Control": "no-store" } });
}
