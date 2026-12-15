import { NextResponse } from "next/server";
import { NOME_PRODUTO } from "@/lib/brand";
import { COOKIE_LOGIN_INDISPONIVEL, VALIDADE_AVISO_INDISPONIVEL_S } from "./login-indisponivel";

/**
 * Resposta 503 do middleware quando o serviço de login está fora do ar (renovação da sessão ou busca das chaves).
 * HTML autônomo: estilo e marca embutidos, nenhum arquivo externo nem da própria aplicação (nada que exija sessão
 * para carregar). Cores e tipografia seguem o resto do produto (fontes do sistema como no `public/offline.html`).
 * O texto não conta a causa técnica nem expõe nada; "Sua sessão foi mantida" é verdade: cookies não são apagados.
 */

const MARCA_SVG =
  '<svg class="marca" viewBox="0 0 100 100" role="img" aria-label="' +
  NOME_PRODUTO +
  '"><g transform="translate(50 50) scale(0.92) translate(-50 -50)">' +
  '<path fill="#C5973A" d="M11.2,10.85 H79 A11,11 0 0 1 79,32.85 H11.2 Q10,32.85 10,31.65 V12.05 Q10,10.85 11.2,10.85 Z"/>' +
  '<path fill="#f7f6f2" d="M11.2,39.05 H63.65 A7.85,7.85 0 0 1 63.65,54.75 H11.2 Q10,54.75 10,53.55 V40.25 Q10,39.05 11.2,39.05 Z"/>' +
  '<path fill="#f7f6f2" d="M11.2,60.95 H48 A6.3,6.3 0 0 1 48,73.55 H11.2 Q10,73.55 10,72.35 V62.15 Q10,60.95 11.2,60.95 Z"/>' +
  '<path fill="#f7f6f2" d="M11.2,79.75 H34.8 A4.7,4.7 0 0 1 34.8,89.15 H11.2 Q10,89.15 10,87.95 V80.95 Q10,79.75 11.2,79.75 Z"/>' +
  "</g></svg>";

const ESTILO =
  ":root{color-scheme:light}*{box-sizing:border-box}" +
  "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;" +
  'font-family:Inter,"Segoe UI",system-ui,-apple-system,sans-serif;background:#f7f6f2;color:#001f1f}' +
  ".card{max-width:420px;width:100%;padding:36px 32px;text-align:center;background:#fff;border-radius:16px;" +
  "border:1px solid #e3e5e1;box-shadow:0 8px 24px rgba(0,31,31,.08)}" +
  ".marca{display:block;width:64px;height:64px;margin:0 auto 18px;border-radius:16px;background:#001f1f}" +
  '.nome{margin:0 0 18px;font-family:"Space Grotesk",Inter,system-ui,sans-serif;font-size:15px;font-weight:600;letter-spacing:-.01em}' +
  "h1{font-size:19px;margin:0 0 8px}p{font-size:14px;line-height:1.6;color:#4d6363;margin:0 0 6px}" +
  ".btn{display:inline-block;margin-top:20px;padding:11px 22px;font-size:14px;font-weight:600;color:#fff;" +
  "background:#001f1f;border-radius:8px;text-decoration:none}.btn:hover,.btn:focus-visible{background:#1e3938}" +
  ".btn:focus-visible{outline:2px solid #22b8b5;outline-offset:2px}";

export function paginaIndisponivel(): string {
  return (
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    `<title>Indisponível por instantes — ${NOME_PRODUTO}</title><style>${ESTILO}</style></head>` +
    `<body><main class="card" role="main">${MARCA_SVG}<p class="nome">${NOME_PRODUTO}</p>` +
    "<h1>Indisponível por instantes</h1>" +
    "<p>O serviço de login está indisponível por instantes.</p>" +
    "<p>Sua sessão foi mantida. Aguarde alguns segundos e tente de novo.</p>" +
    '<a class="btn" href="">Tentar de novo</a></main></body></html>'
  );
}

/** 503 com a página acima, `Retry-After`, sem cache e com o cookie que diz à tela que a causa é a queda do login. */
export function respostaIndisponivel(): NextResponse {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const headers = new Headers({
    "Content-Type": "text/html; charset=utf-8",
    "Retry-After": "5",
    "Cache-Control": "no-store",
  });
  headers.append(
    "Set-Cookie",
    `${COOKIE_LOGIN_INDISPONIVEL}=${Date.now()}; Path=/; Max-Age=${VALIDADE_AVISO_INDISPONIVEL_S}; SameSite=Lax${secure}`
  );
  return new NextResponse(paginaIndisponivel(), { status: 503, headers });
}
