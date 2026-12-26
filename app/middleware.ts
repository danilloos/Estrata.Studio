import { NextResponse, type NextRequest } from "next/server";
import { jwtDaSessao, verificarJwtDetalhado, APP_JWT_COOKIE, APP_SESSION_COOKIE } from "@/lib/neon/session";
import { respostaIndisponivel } from "@/lib/neon/pagina-indisponivel";
import { signOut as neonSignOut } from "@/lib/neon/auth-client";
import { ACTIVE_OBRA_COOKIE, CLIENTE_ASSUMIDO_COOKIE } from "@/lib/auth-cookie";
import {
  LAST_SEEN_COOKIE,
  LAST_SEEN_COOKIE_OPTS,
  MOTIVO_INATIVIDADE,
  sessaoExpiradaPorInatividade,
} from "@/lib/session-timeout";
import { buildCsp } from "@/lib/csp";
import { proximoCaminhoSeguro } from "@/lib/domain/obra/escolha";
import { maptilerStyleUrl } from "@/lib/maptiler";

/**
 * Middleware — renovação do JWT do Neon Auth + proteção de rotas
 * (§Migracao-Neon §3: sessão = cookie HTTP-only `pc_session`; o JWT de
 * ~15 min em `pc_jwt` é renovado aqui quando falta < 60 s).
 *
 * **T-11.4 (2026-07-16):** lógica invertida de blocklist → allowlist.
 * Antes: `PROTECTED_PREFIXES=["/home","/admin"]` protegia só essesprefixos
 * — `/nfe`, `/lotes`, `/ensaios`, `/pendencias` ficavam só com a proteção
 * do layout (`requireActiveProject`), camada única. Agora: **tudo é
 * protegido por padrão** exceto `PUBLIC_PATHS`. O middleware é a primeira
 * linha de defesa; o layout é a segunda (defense in depth).
 *
 * Rotas públicas (não exigem sessão):
 *   - /login
 *   - /recuperar-senha, /recuperar-senha/nova — a 2ª recebe `?token=` de uso
 *     único emitido pelo app e troca por senha numa Server Action.
 *   - /convite (T-79) — mesma mecânica, token do convite.
 *   - /privacidade, /privacidade/<slug> (T-259, T-269), /termos — nota da VDC, política de cada cliente e Termos.
 *   - /restaurar-conta, /restaurar-conta/nova (T-181) — quem restaura uma
 *     conta cancelada não tem sessão; a 2ª recebe `?token=` como a recuperação.
 *
 * `/` (raiz) NÃO é pública — middleware redireciona baseado em auth state:
 *   - deslogado → /login
 *   - logado com obra ativa → /home
 *   - logado sem obra → /obras (escolha de obra, T-207)
 *
 * Usuário logado nunca renderiza /login (T-207): com obra ativa e sem
 * `?stage=picker` → /home; senão → /obras, levando `?next=` se houver.
 * Logado sem obra em /home → /obras. `/obras` NÃO é pública: exige sessão
 * (deslogado → /login?next=/obras) e, ao contrário de `(operacao)`, não exige
 * obra ativa. Demais rotas sem obra ativa seguem como antes (o layout
 * `(operacao)` manda para /obras).
 *
 * **Timeout por inatividade (1h):** cada request autenticado carimba
 * `pavicycle_last_seen`; carimbo mais velho que `INACTIVITY_TIMEOUT_MS`
 * dispara `signOut()` + limpeza de cookies + `/login?motivo=inatividade`.
 * Regra e racional em `lib/session-timeout.ts`. Rotas `/api` entram no
 * mesmo gate (401, sem `getUser()`).
 *
 * **CSP com nonce (T-140):** gera 1 nonce por request e o repassa por dois
 * canais — header `Content-Security-Policy` da resposta (o browser aplica) e
 * header `x-nonce` da REQUISIÇÃO reescrita (Server Components leem via
 * `headers()`, ver `app/layout.tsx`). Só o ramo que efetivamente renderiza
 * página (o `res` final) recebe os dois; os ramos de redirect não têm corpo
 * executável, então CSP neles é sem efeito. Só em produção — dev precisa de
 * `'unsafe-eval'` pro HMR do webpack, que o CSP normal proibiria.
 */
const PUBLIC_PATHS = new Set([
  "/login",
  "/recuperar-senha",
  "/recuperar-senha/nova",
  "/convite",
  "/restaurar-conta",
  "/restaurar-conta/nova",
  // T-259 (DECISÃO-89): textos legais públicos, sem login.
  "/privacidade",
  "/termos",
]);

/**
 * Ticket digital da carga sem login (T-250 fatia 4a, SPECS §Lote-Usina L7): `/c`
 * (busca) e `/c/<código>`. A página lê só por `ticket_carga_publico` (campos
 * permitidos) e limita tentativas.
 */
/** Política de privacidade de cada cliente, sem login (T-269): `/privacidade/<slug>`. */
function ehPoliticaPublicaDeCliente(pathname: string): boolean {
  return pathname.startsWith("/privacidade/");
}

function ehTicketPublicoDeCarga(pathname: string): boolean {
  return pathname === "/c" || pathname.startsWith("/c/");
}

/**
 * Estáticos públicos do PWA (T-60) — bypass do guard de auth:
 *   - /manifest.webmanifest  (instalação; sem dado)
 *   - /offline.html          (fallback do SW; estático, sem dado)
 *   - /sw.js                 já escapa pelo regex `\.js$` abaixo.
 */
const PWA_STATIC_PATHS = new Set(["/manifest.webmanifest", "/offline.html"]);

/**
 * Apaga todo cookie de sessão da resposta: `pc_session`/`pc_jwt`, sobras do
 * Supabase (`sb-*`, de antes da migração), a obra ativa, o cliente assumido do
 * Master Admin (T-209b) e o carimbo de atividade. Usado no logout por inatividade e com sessão revogada.
 */
function limparCookiesDeSessao(req: NextRequest, res: NextResponse) {
  for (const c of req.cookies.getAll()) {
    if (c.name.startsWith("sb-")) res.cookies.delete(c.name);
  }
  res.cookies.delete(APP_SESSION_COOKIE);
  res.cookies.delete(APP_JWT_COOKIE);
  res.cookies.delete(ACTIVE_OBRA_COOKIE);
  res.cookies.delete(CLIENTE_ASSUMIDO_COOKIE);
  res.cookies.delete(LAST_SEEN_COOKIE);
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Estáticos antes de qualquer query Supabase.
  if (
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico" ||
    PWA_STATIC_PATHS.has(pathname) ||
    /\.(png|jpg|jpeg|svg|webp|gif|ico|woff2?|ttf|otf|css|js|map)$/.test(pathname)
  ) {
    return NextResponse.next();
  }

  const carimbo = req.cookies.get(LAST_SEEN_COOKIE)?.value;

  // Rotas de API: sem `getUser()` (custo), mas sob o MESMO gate de
  // inatividade. Expirado devolve 401 — o handler nunca chega a rodar; a
  // limpeza de cookie e o signOut acontecem na próxima navegação de página.
  // O carimbo é só RENOVADO aqui (nunca criado), para não carimbar request
  // anônimo: quem cria é o ramo autenticado abaixo.
  if (pathname.startsWith("/api")) {
    if (sessaoExpiradaPorInatividade(carimbo, Date.now())) {
      return NextResponse.json(
        { error: "Sessão expirada por inatividade." },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }
    const apiRes = NextResponse.next();
    if (carimbo) {
      apiRes.cookies.set(LAST_SEEN_COOKIE, String(Date.now()), LAST_SEEN_COOKIE_OPTS);
    }
    return apiRes;
  }

  // T-140: nonce por request para a CSP. Repassado como header de REQUEST
  // (não só de resposta) para que `headers()` em Server Components — o
  // root layout — consiga lê-lo e aplicar no `<script>` inline.
  const nonce = crypto.randomUUID();
  const requestHeaders = new Headers(req.headers);
  requestHeaders.set("x-nonce", nonce);
  // 0227: o layout de (operacao) lê o caminho para restringir o laboratório às telas de ficha (`set` sobrescreve o do cliente).
  requestHeaders.set("x-pathname", req.nextUrl.pathname);

  // Sessão: JWT do cookie se ainda tem folga; senão renova com o token de
  // sessão. Sessão revogada/expirada no Neon = sem usuário (cookies limpos).
  const sessionToken = req.cookies.get(APP_SESSION_COOKIE)?.value;
  const sessao = sessionToken
    ? await jwtDaSessao(sessionToken, req.cookies.get(APP_JWT_COOKIE)?.value)
    : null;
  // Serviço de login fora do ar na hora de renovar (5xx, tempo esgotado, exceção) e sem token que ainda valha:
  // nem sessão nem "deslogado". Não apaga cookie e nada protegido é servido (503 abaixo).
  const renovacaoIndisponivel = Boolean(sessao && "indisponivel" in sessao);
  // Falha na BUSCA das chaves (cache frio ou vencido com o login fora) também é indisponibilidade, não token inválido:
  // não apaga cookie e, sem conseguir conferir o token, nada protegido é servido (503 abaixo).
  const verificacao = sessao && "jwt" in sessao ? await verificarJwtDetalhado(sessao.jwt) : null;
  const loginIndisponivel = renovacaoIndisponivel || verificacao?.estado === "indisponivel";
  const user = verificacao?.estado === "ok" ? verificacao.user : null;
  const jwtRenovado = user && sessao && "jwt" in sessao && sessao.renovado ? sessao.jwt : null;
  const sessaoMorta = Boolean(sessionToken) && !user && !loginIndisponivel;

  // Server Components deste request leem o JWT novo pelo header de cookie.
  if (jwtRenovado) {
    const outros = req.cookies
      .getAll()
      .filter((c) => c.name !== APP_JWT_COOKIE)
      .map((c) => `${c.name}=${c.value}`);
    requestHeaders.set("cookie", [...outros, `${APP_JWT_COOKIE}=${jwtRenovado}`].join("; "));
  }

  const res = NextResponse.next({ request: { headers: requestHeaders } });
  if (process.env.NODE_ENV === "production") {
    res.headers.set("Content-Security-Policy", buildCsp(nonce, process.env.STORAGE_S3_ENDPOINT, {
        sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
        mapaEstiloUrl: maptilerStyleUrl("streets-v2"),
      }));
  }
  if (sessaoMorta) limparCookiesDeSessao(req, res);

  const isPublic = PUBLIC_PATHS.has(pathname) || ehTicketPublicoDeCarga(pathname) || ehPoliticaPublicaDeCliente(pathname);

  if (loginIndisponivel && !isPublic) {
    return respostaIndisponivel();
  }

  // Timeout por inatividade (1h) — antes de qualquer decisão de rota, para
  // que uma sessão vencida não seja tratada como logada em nenhum ramo.
  if (user && sessaoExpiradaPorInatividade(carimbo, Date.now())) {
    // Revoga a sessão no Neon Auth; a limpeza dos cookies vai em `out`.
    if (sessionToken) await neonSignOut(sessionToken);
    const dest = req.nextUrl.clone();
    dest.pathname = "/login";
    dest.search = "";
    dest.searchParams.set("motivo", MOTIVO_INATIVIDADE);
    // Guarda a tela de origem para voltar a ela depois do login (a página de login
    // sanea o `next` com `proximoCaminhoSeguro`).
    const next = pathname === "/login" ? req.nextUrl.searchParams.get("next") : `${pathname}${req.nextUrl.search}`;
    if (next) dest.searchParams.set("next", proximoCaminhoSeguro(next));
    const out = NextResponse.redirect(dest);
    limparCookiesDeSessao(req, out);
    return out;
  }

  /**
   * Carimba a atividade deste request na resposta que for efetivamente
   * devolvida. Precisa ser aplicado em CADA `return` (inclusive nos
   * redirects, que são respostas novas — cookie setado em `res` se perderia).
   */
  const carimbarAtividade = <T extends NextResponse>(r: T): T => {
    if (user) {
      r.cookies.set(LAST_SEEN_COOKIE, String(Date.now()), LAST_SEEN_COOKIE_OPTS);
    }
    if (jwtRenovado) {
      r.cookies.set(APP_JWT_COOKIE, jwtRenovado, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      });
    }
    return r;
  };

  // Raiz nunca renderiza — redireciona baseado em auth state.
  // Middleware é a primeira linha; app/page.tsx tem redirect("/home")
  // defensivo para o caso de bypass (e.g., matcher desabilitado).
  if (pathname === "/") {
    const dest = req.nextUrl.clone();
    dest.search = "";
    if (user) {
      const activeObra = req.cookies.get(ACTIVE_OBRA_COOKIE)?.value;
      if (activeObra) {
        dest.pathname = "/home";
      } else {
        dest.pathname = "/obras";
      }
    } else {
      dest.pathname = "/login";
    }
    return carimbarAtividade(NextResponse.redirect(dest));
  }

  // (a) Rota protegida (não-pública) sem sessão → /login
  if (!isPublic && !user) {
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Logado acessando /login: nunca renderiza o login (T-207).
  if (user && pathname === "/login") {
    const activeObra = req.cookies.get(ACTIVE_OBRA_COOKIE)?.value;
    const wantsPicker = req.nextUrl.searchParams.get("stage") === "picker" || !activeObra;
    const dest = req.nextUrl.clone();
    if (wantsPicker) {
      const next = req.nextUrl.searchParams.get("next");
      dest.pathname = "/obras";
      dest.search = "";
      if (next) dest.searchParams.set("next", next);
    } else {
      dest.pathname = "/home";
      dest.search = "";
    }
    return carimbarAtividade(NextResponse.redirect(dest));
  }

  // Logado sem obra ativa em /home → escolha de obra.
  if (user && pathname === "/home" && !req.cookies.get(ACTIVE_OBRA_COOKIE)?.value) {
    const dest = req.nextUrl.clone();
    dest.pathname = "/obras";
    dest.search = "";
    return carimbarAtividade(NextResponse.redirect(dest));
  }

  // Repassa cookies atualizados (JWT renovado + carimbo).
  return carimbarAtividade(res);
}

export const config = {
  matcher: [
    /*
     * Matcha tudo exceto:
     * - _next/static, _next/image
     * - favicon, assets com extensão
     */
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
