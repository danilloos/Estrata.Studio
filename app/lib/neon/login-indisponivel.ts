/**
 * Aviso de "serviço de login indisponível" entre o servidor e a tela. Sem `server-only`: o middleware (Edge) grava e
 * o navegador lê.
 *
 * Quando o middleware responde 503 por falta do serviço de login, deixa este cookie curto (legível pelo navegador,
 * só um carimbo de tempo, sem dado pessoal). Uma Server Action que recebe o 503 lança o mesmo erro genérico do Next
 * que uma sessão expirada lança ("unexpected response"); o cookie é o que diz à tela qual das duas coisas aconteceu,
 * sem pedir nada ao servidor (que está fora) e sem mudar os 12 formulários que já repassam o erro ao aviso.
 */
export const COOKIE_LOGIN_INDISPONIVEL = "estrata_login_indisponivel";

/** Quanto tempo o aviso vale (segundos). Depois disso, o mesmo erro volta a significar sessão expirada. */
export const VALIDADE_AVISO_INDISPONIVEL_S = 30;

export const MSG_SERVICO_INDISPONIVEL = "Serviço indisponível por instantes. Seus dados não foram enviados; tente de novo.";

/** `true` se o servidor avisou há pouco (cookie recente) que o serviço de login está fora. */
export function loginIndisponivelRecente(cookies: string, agoraMs: number = Date.now()): boolean {
  for (const parte of cookies.split(";")) {
    const i = parte.indexOf("=");
    if (i < 0 || parte.slice(0, i).trim() !== COOKIE_LOGIN_INDISPONIVEL) continue;
    const desde = Number(parte.slice(i + 1).trim());
    return Number.isFinite(desde) && desde > 0 && desde <= agoraMs + 5000 && agoraMs - desde < VALIDADE_AVISO_INDISPONIVEL_S * 1000;
  }
  return false;
}
