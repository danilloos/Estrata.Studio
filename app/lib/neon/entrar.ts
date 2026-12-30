import "server-only";

import { z } from "@/lib/zod";
import { logger } from "@/lib/logger";
import { signInEmail } from "./auth-client";
import { esperaLoginRestanteS, fraseDeEspera, registrarFalhaDeSenha, registrarSucessoDeLogin } from "./espera-login";
import { ipDoCliente, tentativaBloqueada, type RegraTentativa } from "./tentativas";

/**
 * Miolo do login, usado pela tela do site (`entrarAction`) e pelo aplicativo de campo (`/api/movel/entrar`): mesmos
 * limites, mesma espera e mesmas frases. Fora de `auth-actions.ts` de propósito: lá é `"use server"` e todo export vira
 * endpoint; este devolve o token de sessão.
 */

const MSG_LOGIN_INDISPONIVEL = "O serviço de login está indisponível por instantes. Tente de novo em alguns segundos.";

// T-214 C-01/C-03 (DECISÃO-30): limites por e-mail, por IP e global, no banco.
// T-273 (DECISÃO-107): o global só alarma (`soAlarme`); bloqueiam e-mail e IP.
const UM_MINUTO_S = 60;
const LOGIN_POR_EMAIL = 10;
const LOGIN_POR_IP = 30;
const LOGIN_GLOBAL = 300;

function regrasLogin(email: string, ip: string): RegraTentativa[] {
  return [
    { chave: `login:${email}`, limite: LOGIN_POR_EMAIL, janelaS: UM_MINUTO_S },
    { chave: `login-ip:${ip}`, limite: LOGIN_POR_IP, janelaS: UM_MINUTO_S, ip },
    { chave: "login-global", limite: LOGIN_GLOBAL, janelaS: UM_MINUTO_S, soAlarme: true },
  ];
}

const credenciais = z.object({ email: z.string().trim().email(), password: z.string().min(1) });

export type LoginConferido =
  | { ok: true; sessionToken: string; userId: string | undefined }
  /** `status` é o HTTP da rota do aplicativo; `esperaS`, os segundos até a próxima tentativa valer. */
  | { ok: false; status: 400 | 401 | 403 | 429 | 500 | 503; error: string; esperaS?: number };

export async function conferirLogin(email: unknown, password: unknown): Promise<LoginConferido> {
  const parsed = credenciais.safeParse({ email, password });
  if (!parsed.success) return { ok: false, status: 400, error: "Preencha e-mail e senha." };

  // Por e-mail (força bruta contra uma conta), por IP (varredura de senha entre
  // contas) e global. O IP vem do Cloudflare (lib/neon/tentativas).
  const emailChave = parsed.data.email.toLowerCase();
  const ip = await ipDoCliente();
  if (await tentativaBloqueada(regrasLogin(emailChave, ip))) {
    return { ok: false, status: 429, error: "Muitas tentativas. Aguarde um minuto e tente de novo." };
  }

  // Espera crescente por conta e lugar (0188): o lugar é o IP de quem chama. Durante a espera a senha NÃO é conferida:
  // o serviço de login nem é chamado e a espera não cresce. Mesma resposta para e-mail cadastrado e inexistente (o
  // contador não consulta usuário) e para qualquer estado interno da conta: a frase é sempre a mesma.
  const espera = await esperaLoginRestanteS(emailChave, ip);
  if (espera > 0) {
    return { ok: false, status: 429, error: `Muitas tentativas. ${fraseDeEspera(espera)}`, esperaS: espera };
  }

  // Serviço de login fora do ar (exceção de rede ou 5xx) não é senha errada: não soma falha à espera.
  let r: Awaited<ReturnType<typeof signInEmail>>;
  try {
    r = await signInEmail(parsed.data.email, parsed.data.password);
  } catch (err) {
    logger.warn({ err }, "[auth] conferirLogin: serviço de login indisponível");
    return { ok: false, status: 503, error: MSG_LOGIN_INDISPONIVEL };
  }
  if (!r.ok) {
    if (r.status === 403) return { ok: false, status: 403, error: "Seu acesso está bloqueado. Fale com o administrador." };
    if (r.status === 401 || r.status === 400) {
      const proxima = await registrarFalhaDeSenha(emailChave, ip);
      return proxima > 0
        ? { ok: false, status: 401, error: `E-mail ou senha incorretos. ${fraseDeEspera(proxima)}`, esperaS: proxima }
        : { ok: false, status: 401, error: "E-mail ou senha incorretos." };
    }
    if (r.status >= 500) {
      logger.warn({ code: r.code, status: r.status }, "[auth] conferirLogin: serviço de login indisponível");
      return { ok: false, status: 503, error: MSG_LOGIN_INDISPONIVEL };
    }
    logger.error({ code: r.code, status: r.status }, "[auth] conferirLogin");
    return { ok: false, status: 500, error: "Não foi possível entrar agora. Tente novamente." };
  }
  await registrarSucessoDeLogin(emailChave, ip);
  return { ok: true, sessionToken: r.sessionToken, userId: r.user?.id };
}
