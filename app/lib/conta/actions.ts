"use server";

import { cookies } from "next/headers";
import { z } from "@/lib/zod";
import { APP_URL } from "@/lib/app-url";
import { requireUser } from "@/lib/auth";
import { ACTIVE_OBRA_COOKIE } from "@/lib/auth-cookie";
import { logger } from "@/lib/logger";
import { resetPassword, signInEmail } from "@/lib/neon/auth-client";
import { gravarSessao } from "@/lib/neon/gravar-sessao";
import { APP_JWT_COOKIE, APP_SESSION_COOKIE, SESSION_COOKIE_OPTS } from "@/lib/neon/session";
import { RECUPERACAO_TTL_HORAS, buscarUsuarioPorEmail, emitirTokenSenha } from "@/lib/neon/usuarios";
import { notificarRestauracaoConta } from "@/lib/notifications/templates";
import { estourouLimite } from "@/lib/rate-limit";
import { LAST_SEEN_COOKIE } from "@/lib/session-timeout";
import {
  FRASE_LOGIN_INDISPONIVEL,
  fraseUltimoAdministrador,
  LoginIndisponivelError,
} from "@/lib/acesso/ultimo_administrador";
import { emailHmac, hmacIgual } from "./email_hmac";
import {
  alvoDaRestauracao,
  cancelarIdentidade,
  contaCanceladaPorHmac,
  ehPlatformAdmin,
  lerConta,
  outroAdminAtivo,
  prepararRestauracao,
  reativarIdentidade,
  UltimoAdminError,
} from "./identidade";

/**
 * Cancelar e restaurar a própria conta — SPECS-Pavicycle.studio.md
 * §Conta-Cancelamento §3/§5.
 *
 * `"use server"`: TODO export daqui vira endpoint chamável pelo browser — por
 * isso só as três actions saem; SQL em `./identidade`, HMAC em `./email_hmac`.
 *
 * Log: nunca e-mail, senha, token, HMAC nem pepper. Erro de SQL loga só o
 * `code` — o `detail` do Postgres repete o valor da chave (HMAC, e-mail).
 */

export type ContaActionState = { ok: true } | { ok: false; error: string };

const SENHA_MIN = 8;
const JANELA_15_MIN = 15 * 60_000;
const RESTAURACOES_POR_JANELA = 30;
const OK: ContaActionState = { ok: true };
const ERRO_CANCELAR: ContaActionState = { ok: false, error: "Não foi possível cancelar agora." };
const ULTIMO_ADMIN: ContaActionState = { ok: false, error: fraseUltimoAdministrador("cancelar") };
const LOGIN_INDISPONIVEL: ContaActionState = { ok: false, error: FRASE_LOGIN_INDISPONIVEL };
const LINK_EXPIRADO: ContaActionState = {
  ok: false,
  error: "Este link expirou ou já foi usado. Peça um novo.",
};
const COOKIES_DE_SESSAO = [APP_SESSION_COOKIE, APP_JWT_COOKIE, ACTIVE_OBRA_COOKIE, LAST_SEEN_COOKIE];
const ERRO_RESTAURAR: ContaActionState = {
  ok: false,
  error: "Não foi possível restaurar a conta agora. Tente novamente.",
};
const nomeSchema = z.string().trim().min(2).max(120);
const emailSchema = z.string().trim().email();

function codigoDoErro(err: unknown): string | undefined {
  return typeof err === "object" && err !== null && "code" in err
    ? String((err as { code: unknown }).code)
    : undefined;
}

function pepperAusente(origem: string): void {
  logger.error({ env: "CONTA_EMAIL_PEPPER" }, `[conta] ${origem}: segredo não configurado`);
}

/**
 * §3: reconfirma a senha, aplica as guardas (platform admin, último admin) e
 * anonimiza numa transação. Sem pepper recusa — sem segredo não haveria como
 * restaurar depois. Guardas antes da senha: o login de conferência abre uma
 * sessão no Auth, e só o caminho que cancela a apaga em seguida.
 */
export async function cancelarContaAction(senhaAtual: string): Promise<ContaActionState> {
  const user = await requireUser();
  if (estourouLimite(`cancelar:${user.id}`, 5, JANELA_15_MIN)) {
    return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos e tente de novo." };
  }

  try {
    const conta = await lerConta(user.id);
    if (!conta) return ERRO_CANCELAR;

    const hmac = emailHmac(conta.email);
    if (!hmac) {
      pepperAusente("cancelarContaAction");
      return ERRO_CANCELAR;
    }

    if (await ehPlatformAdmin(user.id)) {
      return { ok: false, error: "Administradores da plataforma não cancelam a conta por aqui." };
    }
    if (conta.isTenantAdmin && !(await outroAdminAtivo(conta.tenantId, user.id))) return ULTIMO_ADMIN;

    const login = await signInEmail(conta.email, senhaAtual);
    if (!login.ok) {
      if (login.status === 400 || login.status === 401) return { ok: false, error: "Senha incorreta." };
      logger.error({ code: login.code, status: login.status }, "[conta] cancelarContaAction: conferência de senha");
      return ERRO_CANCELAR;
    }

    await cancelarIdentidade(user.id, hmac);
  } catch (err) {
    // Guarda refeita com trava na transação: outro admin cancelou no meio.
    if (err instanceof UltimoAdminError) return ULTIMO_ADMIN;
    if (err instanceof LoginIndisponivelError) return LOGIN_INDISPONIVEL;
    logger.error({ code: codigoDoErro(err) }, "[conta] cancelarContaAction");
    return ERRO_CANCELAR;
  }

  // Mesmo conjunto que `limparCookiesDeSessao` (middleware.ts) limpa no logout.
  const jar = await cookies();
  for (const nome of COOKIES_DE_SESSAO) jar.set(nome, "", { ...SESSION_COOKIE_OPTS, maxAge: 0 });
  return OK;
}

/**
 * §5.2 — anti-enumeração: qualquer caminho ligado a conta responde `{ ok: true }`
 * (inclusive sem pepper, rate limit e erro). Só envia o link se o HMAC bate
 * numa conta cancelada e nenhuma conta ativa usa o e-mail.
 */
export async function solicitarRestauracaoAction(email: string): Promise<ContaActionState> {
  const parsed = emailSchema.safeParse(email);
  if (!parsed.success) return { ok: false, error: "Informe um e-mail válido." };
  // Minúsculo antes de HMAC/identidade/envio: a identidade restaurada guarda o
  // e-mail em minúsculas (§Conta-Cancelamento §5.2), como o resto do cadastro.
  const alvo = parsed.data.toLowerCase();

  // Teto global antes do por e-mail (T-191b): endpoint público, e-mail distinto
  // por request escaparia do limite por e-mail. Chave lógica, nunca IP (atrás
  // do proxy do Render o IP é o mesmo para todos — ver `lib/rate-limit.ts`).
  if (estourouLimite("restaurar:*", RESTAURACOES_POR_JANELA, JANELA_15_MIN)) return OK;
  if (estourouLimite(`restaurar:${alvo}`, 3, JANELA_15_MIN)) return OK;

  const hmac = emailHmac(alvo);
  if (!hmac) {
    pepperAusente("solicitarRestauracaoAction");
    return OK;
  }

  try {
    const cancelada = await contaCanceladaPorHmac(hmac);
    if (!cancelada || (await buscarUsuarioPorEmail(alvo))) return OK;
    // Só confere; o e-mail em claro entra na identidade na conclusão (§5.3).
    if (!(await prepararRestauracao(cancelada.userId, alvo))) return OK;

    const token = await emitirTokenSenha(cancelada.userId, RECUPERACAO_TTL_HORAS);
    void notificarRestauracaoConta({
      email: alvo,
      link: `${APP_URL}/restaurar-conta/nova?token=${encodeURIComponent(token)}`,
    });
  } catch (err) {
    logger.error({ code: codigoDoErro(err) }, "[conta] solicitarRestauracaoAction");
  }
  return OK;
}

/**
 * §5.3 — troca o token por senha nova, reativa a conta (sem devolver
 * projetos) e já abre a sessão. Token só vale para conta ainda cancelada.
 *
 * O e-mail vem digitado de novo (T-191c): a identidade cancelada não o guarda
 * em claro até aqui, só o HMAC. Se o HMAC do digitado não bate com o da conta
 * do token, a resposta é a do link expirado e o token NÃO é consumido.
 */
export async function restaurarContaComTokenAction(
  token: string,
  novaSenha: string,
  nome: string,
  email: string
): Promise<ContaActionState> {
  if (!token) return { ok: false, error: "Link inválido. Peça um novo." };
  if (!novaSenha || novaSenha.length < SENHA_MIN) {
    return { ok: false, error: `A senha precisa ter ao menos ${SENHA_MIN} caracteres.` };
  }
  const nomeOk = nomeSchema.safeParse(nome);
  if (!nomeOk.success) return { ok: false, error: "Informe seu nome (2 a 120 caracteres)." };
  const emailOk = emailSchema.safeParse(email);
  if (!emailOk.success) return { ok: false, error: "Informe o e-mail da conta." };
  const emailConta = emailOk.data.toLowerCase();

  try {
    const alvo = await alvoDaRestauracao(token);
    if (!alvo) return LINK_EXPIRADO;

    const hmac = emailHmac(emailConta);
    if (!hmac) {
      pepperAusente("restaurarContaComTokenAction");
      return ERRO_RESTAURAR;
    }
    if (!hmacIgual(hmac, alvo.emailHmac)) return LINK_EXPIRADO;

    const r = await resetPassword(token, novaSenha);
    if (!r.ok) {
      logger.warn({ code: r.code, status: r.status }, "[conta] restaurarContaComTokenAction: reset");
      return LINK_EXPIRADO;
    }

    await reativarIdentidade(alvo.userId, emailConta, nomeOk.data);

    const login = await signInEmail(emailConta, novaSenha);
    if (login.ok) await gravarSessao(login.sessionToken);
    else logger.warn({ code: login.code, status: login.status }, "[conta] restaurarContaComTokenAction: login");
  } catch (err) {
    logger.error({ code: codigoDoErro(err) }, "[conta] restaurarContaComTokenAction");
    return ERRO_RESTAURAR;
  }
  return OK;
}
