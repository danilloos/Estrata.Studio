// T-224 F3 (C-26) — POST em /api/** só vale vindo do próprio site.
// Cookie de sessão é SameSite=Lax, mas isto fecha o resto: um site de fora não
// consegue disparar escrita em nome do usuário logado.
//
// Regras:
//  1. Com `Origin`: o host dele tem de ser igual ao host da requisição
//     (`x-forwarded-host` atrás do proxy do Render, senão `host` da URL).
//  2. Sem `Origin`: se o navegador mandou `Sec-Fetch-Site`, só "same-origin"
//     e "none" passam. Sem nenhum dos dois (cliente que não é navegador,
//     testes) passa — a autenticação continua valendo.

function hostDaRequisicao(req: Request): string {
  const encaminhado = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  if (encaminhado) return encaminhado.toLowerCase();
  return new URL(req.url).host.toLowerCase();
}

export function origemPermitida(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (origin !== null) {
    try {
      return new URL(origin).host.toLowerCase() === hostDaRequisicao(req);
    } catch {
      return false; // "null" ou ilegível
    }
  }
  const site = req.headers.get("sec-fetch-site");
  if (site === null) return true;
  return site === "same-origin" || site === "none";
}

/** `null` = pode seguir; senão devolve o 403 pronto (sem dizer o motivo). */
export function recusarOrigemInvalida(req: Request): Response | null {
  if (origemPermitida(req)) return null;
  return Response.json({ error: "Requisição recusada." }, { status: 403 });
}
