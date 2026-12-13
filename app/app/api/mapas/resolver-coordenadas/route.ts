/**
 * Route handler `/api/mapas/resolver-coordenadas` (Mapas F6).
 *
 * Resolve link curto do Google Maps (`maps.app.goo.gl`/`goo.gl`) seguindo o
 * redirect server-side (CORS bloqueia isso no client) e extraindo lat/lng
 * da URL final. Mesma arquitetura de sessão do proxy BrasilAPI.
 *
 * Allowlist de host (`isGoogleMapsHost`) antes E depois do fetch — sem ela,
 * qualquer URL colada faria este endpoint buscar server-side (SSRF).
 */

import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { isGoogleMapsHost, parseCoordsFromMapsUrl } from "@/lib/mapas/google-maps";
import { logger } from "@/lib/logger";
import { estourouLimite, respostaRateLimit } from "@/lib/rate-limit";
import { recusarOrigemInvalida } from "@/lib/http/origem";
import { NOME_PRODUTO } from "@/lib/brand";

export const dynamic = "force-dynamic";

/** Teto de hops seguidos manualmente (T-114). Encurtador do Google usa 1-2. */
const MAX_REDIRECTS = 5;

export async function POST(req: NextRequest) {
  const origemInvalida = recusarOrigemInvalida(req);
  if (origemInvalida) return origemInvalida;
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ ok: false, erro: "Não autenticado." }, { status: 401 });
  }

  // T-137: dispara fetch de saída por request — sem limite vira amplificador
  // de tráfego saindo do IP do serviço (a allowlist de host já fecha o SSRF,
  // isto fecha o abuso de volume).
  if (estourouLimite(`mapas-resolver:${user.id}`, 20, 60_000)) {
    return respostaRateLimit();
  }

  const body = (await req.json().catch(() => null)) as { url?: string } | null;
  const url = body?.url?.trim();
  if (!url || !isGoogleMapsHost(url)) {
    return NextResponse.json(
      { ok: false, erro: "URL do Google Maps inválida." },
      { status: 400 }
    );
  }

  const direto = parseCoordsFromMapsUrl(url);
  if (direto) {
    return NextResponse.json({ ok: true, ...direto });
  }

  try {
    // T-114: `redirect: "manual"` + validação de CADA hop.
    //
    // Com `redirect: "follow"` (como era), o runtime percorria a cadeia
    // inteira e só then checava a URL final — então um encurtador apontando
    // para um host interno já tinha SIDO REQUISITADO quando a validação
    // reprovava. SSRF cego: a resposta era descartada e o 422 saía correto,
    // mas a requisição chegava a sair do IP do serviço. Aqui nenhum hop é
    // seguido sem passar pela allowlist antes.
    let alvo = url;
    let res: Response | null = null;

    for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
      if (!isGoogleMapsHost(alvo)) {
        return NextResponse.json(
          { ok: false, erro: "O link não resolveu pra uma URL do Google Maps." },
          { status: 422 }
        );
      }

      res = await fetch(alvo, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": `${NOME_PRODUTO}/1.0 maps-link-resolver` },
        signal: AbortSignal.timeout(8000),
      });

      const location = res.headers.get("location");
      if (res.status < 300 || res.status >= 400 || !location) break;

      // `Location` pode ser relativo — resolve contra o hop atual antes de
      // validar, senão um `/..` escaparia da checagem de host.
      alvo = new URL(location, alvo).toString();
      res = null;
    }

    if (!res) {
      return NextResponse.json(
        { ok: false, erro: "O link tem redirecionamentos demais." },
        { status: 422 }
      );
    }

    // A URL final é o último `alvo` já validado no topo do loop — `res.url`
    // vem vazio com `redirect: "manual"`.
    const coords = parseCoordsFromMapsUrl(alvo);
    if (!coords) {
      return NextResponse.json(
        { ok: false, erro: "Não achamos coordenadas nesse link." },
        { status: 422 }
      );
    }
    return NextResponse.json({ ok: true, ...coords });
  } catch (err) {
    logger.warn({ err }, "[mapas.resolverCoordenadas]");
    return NextResponse.json(
      { ok: false, erro: "Falha ao resolver o link. Tente novamente." },
      { status: 502 }
    );
  }
}
