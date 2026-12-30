"use server";

import { cookies } from "next/headers";
import { z } from "@/lib/zod";
import { logger } from "@/lib/logger";
import { APP_URL } from "@/lib/app-url";
import { adminSql } from "@/lib/supabase-admin";
import { clearActiveObraId } from "@/lib/auth";
import { gravarAceiteTermos } from "@/lib/lgpd/aceite";
import { MSG_OPERADOR_NAO_CONFIGURADO, operadorConfigurado } from "@/lib/instalacao/servidor";
import { AceiteSchema, MSG_ACEITE_OBRIGATORIO } from "@/lib/lgpd/termos";
import { clearClienteAssumido } from "@/lib/platform/cliente_cookie";
import { notificarRecuperacaoSenha, notificarSenhaAlterada } from "@/lib/notifications/templates";
import {
  changePassword,
  getSessionUser,
  resetPassword,
  signInEmail,
} from "./auth-client";
import { gravarSessao } from "./gravar-sessao";
import {
  esperaLoginRestanteS,
  fraseDeEspera,
  registrarFalhaDeSenha,
  registrarSucessoDeLogin,
  zerarEsperaDaConta,
} from "./espera-login";
import { ipDoCliente, tentativaBloqueada, type RegraTentativa } from "./tentativas";
import { APP_SESSION_COOKIE } from "./session";
import {
  RECUPERACAO_TTL_HORAS,
  buscarUsuarioPorEmail,
  emitirTokenSenha,
} from "./usuarios";

/**
 * Server Actions de autenticação — SPECS §Migracao-Neon §3, fase M3.
 * Substituem as chamadas `supabase.auth.*` que rodavam no BROWSER: com o
 * Neon Auth a credencial é o cookie HTTP-only `pc_session`, que só o
 * servidor grava.
 */

export type AuthActionState = { ok: true } | { ok: false; error: string };

/** T-209: `escolherCliente` = o usuário é Master Admin e deve passar por /clientes. */
export type EntrarState =
  | { ok: true; escolherCliente: boolean }
  /** `esperaS`: segundos até a próxima tentativa valer (espera crescente por e-mail); a tela segura o botão. */
  | { ok: false; error: string; esperaS?: number };

const MSG_LOGIN_INDISPONIVEL = "O serviço de login está indisponível por instantes. Tente de novo em alguns segundos.";

const SENHA_MIN = 8;
/** Limite do Neon Auth (Better Auth: 128 por padrão). O provedor recusa acima disso com `PASSWORD_TOO_LONG`. */
const SENHA_MAX = 128;
const MSG_SENHA_LONGA = `Use no máximo ${SENHA_MAX} caracteres.`;

// T-214 C-01/C-03 (DECISÃO-30): limites por e-mail, por IP e global, no banco.
// T-273 (DECISÃO-107): o global só alarma (`soAlarme`); bloqueiam e-mail e IP.
const UM_MINUTO_S = 60;
const QUINZE_MINUTOS_S = 15 * 60;
const UMA_HORA_S = 60 * 60;
const LOGIN_POR_EMAIL = 10;
const LOGIN_POR_IP = 30;
const LOGIN_GLOBAL = 300;
const RECUPERAR_POR_EMAIL = 3;
const RECUPERAR_POR_IP = 10;
const RECUPERAR_GLOBAL = 100;
// T-224 F3: trocar senha é palpite da senha atual por quem roubou a sessão.
const TROCAR_SENHA_POR_IP = 10;

async function regrasLogin(email: string): Promise<RegraTentativa[]> {
  const ip = await ipDoCliente();
  return [
    { chave: `login:${email}`, limite: LOGIN_POR_EMAIL, janelaS: UM_MINUTO_S },
    { chave: `login-ip:${ip}`, limite: LOGIN_POR_IP, janelaS: UM_MINUTO_S, ip },
    { chave: "login-global", limite: LOGIN_GLOBAL, janelaS: UM_MINUTO_S, soAlarme: true },
  ];
}

async function regrasRecuperacao(email: string): Promise<RegraTentativa[]> {
  const ip = await ipDoCliente();
  return [
    { chave: `recuperar:${email}`, limite: RECUPERAR_POR_EMAIL, janelaS: QUINZE_MINUTOS_S },
    { chave: `recuperar-ip:${ip}`, limite: RECUPERAR_POR_IP, janelaS: UMA_HORA_S, ip },
    { chave: "recuperar-global", limite: RECUPERAR_GLOBAL, janelaS: UMA_HORA_S, soAlarme: true },
  ];
}
const credenciais = z.object({ email: z.string().trim().email(), password: z.string().min(1) });

export async function entrarAction(email: string, password: string): Promise<EntrarState> {
  const parsed = credenciais.safeParse({ email, password });
  if (!parsed.success) return { ok: false, error: "Preencha e-mail e senha." };

  // Por e-mail (força bruta contra uma conta), por IP (varredura de senha entre
  // contas) e global. O IP vem do Cloudflare (lib/neon/tentativas).
  const emailChave = parsed.data.email.toLowerCase();
  if (await tentativaBloqueada(await regrasLogin(emailChave))) {
    return { ok: false, error: "Muitas tentativas. Aguarde um minuto e tente de novo." };
  }

  // Espera crescente por conta e lugar (0188): o lugar é o IP de quem chama. Durante a espera a senha NÃO é conferida:
  // o serviço de login nem é chamado e a espera não cresce. Mesma resposta para e-mail cadastrado e inexistente (o
  // contador não consulta usuário) e para qualquer estado interno da conta: a frase é sempre a mesma.
  const ip = await ipDoCliente();
  const espera = await esperaLoginRestanteS(emailChave, ip);
  if (espera > 0) {
    return { ok: false, error: `Muitas tentativas. ${fraseDeEspera(espera)}`, esperaS: espera };
  }

  // Serviço de login fora do ar (exceção de rede ou 5xx) não é senha errada: não soma falha à espera.
  let r: Awaited<ReturnType<typeof signInEmail>>;
  try {
    r = await signInEmail(parsed.data.email, parsed.data.password);
  } catch (err) {
    logger.warn({ err }, "[auth] entrarAction: serviço de login indisponível");
    return { ok: false, error: MSG_LOGIN_INDISPONIVEL };
  }
  if (!r.ok) {
    if (r.status === 403) return { ok: false, error: "Seu acesso está bloqueado. Fale com o administrador." };
    if (r.status === 401 || r.status === 400) {
      const proxima = await registrarFalhaDeSenha(emailChave, ip);
      return proxima > 0
        ? { ok: false, error: `E-mail ou senha incorretos. ${fraseDeEspera(proxima)}`, esperaS: proxima }
        : { ok: false, error: "E-mail ou senha incorretos." };
    }
    if (r.status >= 500) {
      logger.warn({ code: r.code, status: r.status }, "[auth] entrarAction: serviço de login indisponível");
      return { ok: false, error: MSG_LOGIN_INDISPONIVEL };
    }
    logger.error({ code: r.code, status: r.status }, "[auth] entrarAction");
    return { ok: false, error: "Não foi possível entrar agora. Tente novamente." };
  }
  await gravarSessao(r.sessionToken);
  await registrarSucessoDeLogin(emailChave, ip);

  // T-209 (D2, §12): todo login do Master Admin começa pela escolha de cliente.
  // O cliente assumido vive num cookie POR NAVEGADOR (`pavicycle_cliente_assumido`),
  // então o login só o apaga neste navegador — nada é escrito no banco e uma aba
  // aberta em outro aparelho não muda de cliente. O id vem do próprio sign-in
  // (sem chamada extra ao Auth); a conexão do dono só LÊ `platform_admin` porque
  // o usuário ainda não tem JWT nesta requisição.
  // O cookie é apagado SEMPRE (para quem não é Master não faz diferença): se a
  // leitura de `platform_admin` abaixo falhar, o Master não pode entrar com o
  // cliente da sessão anterior ainda ativo.
  try {
    await clearClienteAssumido();
  } catch (err) {
    logger.warn({ err }, "[auth] entrarAction: limpar cliente assumido");
  }
  let escolherCliente = false;
  try {
    const uid = r.user?.id;
    if (!uid) {
      logger.warn("[auth] entrarAction: sign-in sem usuário, escolha de cliente não verificada");
    } else {
      const sql = adminSql();
      const [master] = await sql`select 1 as ok from public.platform_admin where id = ${uid}`;
      if (master) {
        await clearActiveObraId();
        escolherCliente = true;
      }
    }
  } catch (err) {
    logger.warn({ err }, "[auth] entrarAction: contexto de Master Admin");
  }
  return { ok: true, escolherCliente };
}

/** Anti-enumeração: responde ok sempre; só envia se a conta existir. */
export async function solicitarRecuperacaoAction(email: string): Promise<AuthActionState> {
  const parsed = z.string().trim().email().safeParse(email);
  if (!parsed.success) return { ok: false, error: "Informe um e-mail válido." };

  if (await tentativaBloqueada(await regrasRecuperacao(parsed.data.toLowerCase()))) return { ok: true };

  // Sem await: a resposta sai no mesmo tempo para conta existente e
  // inexistente (C-03 — o tempo denunciava quais e-mails têm conta).
  void enviarRecuperacao(parsed.data);
  return { ok: true };
}

async function enviarRecuperacao(email: string): Promise<void> {
  try {
    const usuario = await buscarUsuarioPorEmail(email);
    if (!usuario) return;
    const token = await emitirTokenSenha(usuario.id, RECUPERACAO_TTL_HORAS);
    await notificarRecuperacaoSenha({
      email: usuario.email,
      link: `${APP_URL}/recuperar-senha/nova?token=${encodeURIComponent(token)}`,
    });
  } catch (err) {
    logger.error({ err }, "[auth] solicitarRecuperacaoAction");
  }
}

/**
 * P-11: o link de convite/recuperação ainda vale? Só lê (select); não consome o token,
 * então a tela já avisa de link usado/vencido ao abrir, sem esperar o envio da senha.
 */
export async function linkSenhaValidoAction(token: string): Promise<boolean> {
  if (!token) return false;
  const rows = await adminSql()`
    select 1 as ok from neon_auth.verification v
     where v.identifier = ${`reset-password:${token}`} and v."expiresAt" > now()
     limit 1`;
  return rows.length > 0;
}

/**
 * Troca o token de uso único (convite ou recuperação) por uma senha e já
 * abre a sessão. O e-mail sai do próprio token antes de consumi-lo. Se a
 * conta já tinha senha (recuperação), avisa "senha alterada"; no convite a
 * senha é a primeira e não há aviso.
 *
 * T-259 (DECISÃO-87 D5/D17): a primeira senha é o aceite do convite. Sem senha anterior, exige as duas
 * caixas (política do cliente + 18 anos; validadas aqui, não só no cliente) e grava o aceite da versão vigente ANTES de
 * consumir o token. Recuperação de conta que já tinha senha não pede aceite.
 */
export async function definirSenhaComTokenAction(
  token: string,
  novaSenha: string,
  aceite?: { politica: boolean; maior18: boolean }
): Promise<AuthActionState> {
  if (!token) return { ok: false, error: "Link inválido. Peça um novo." };
  if (!novaSenha || novaSenha.length < SENHA_MIN) {
    return { ok: false, error: `A senha precisa ter ao menos ${SENHA_MIN} caracteres.` };
  }
  if (novaSenha.length > SENHA_MAX) return { ok: false, error: MSG_SENHA_LONGA };

  const sql = adminSql();
  const [alvo] = await sql`
    select u.id, u.email,
           exists (select 1 from neon_auth.account a where a."userId" = u.id and a.password is not null) as tinha_senha
      from neon_auth.verification v
      join neon_auth."user" u on u.id::text = v.value
     where v.identifier = ${`reset-password:${token}`} and v."expiresAt" > now()
     limit 1`;
  if (!alvo) return { ok: false, error: "Este link expirou ou já foi usado. Peça um novo." };

  if (!alvo.tinha_senha) {
    if (!operadorConfigurado()) return { ok: false, error: MSG_OPERADOR_NAO_CONFIGURADO };
    if (!AceiteSchema.safeParse(aceite).success) return { ok: false, error: MSG_ACEITE_OBRIGATORIO };
    if (!(await gravarAceiteTermos(alvo.id as string))) {
      return { ok: false, error: "Não foi possível registrar o aceite agora. Tente de novo." };
    }
  }

  const r = await resetPassword(token, novaSenha);
  if (!r.ok) {
    logger.warn({ code: r.code, status: r.status }, "[auth] definirSenhaComTokenAction");
    if (r.code === "PASSWORD_TOO_LONG") return { ok: false, error: MSG_SENHA_LONGA };
    return { ok: false, error: "Este link expirou ou já foi usado. Peça um novo." };
  }

  // C-02: quem redefine por suspeita derruba o invasor. As sessões antigas
  // saem antes de abrir a nova; falha aqui não desfaz a troca de senha.
  try {
    await sql`delete from neon_auth.session where "userId" = ${alvo.id}`;
  } catch (err) {
    logger.error({ err }, "[auth] definirSenhaComTokenAction: revogar sessões antigas");
  }

  if (alvo.tinha_senha) void notificarSenhaAlterada({ email: alvo.email as string });
  // Redefinir concluída zera a conta toda: todos os lugares e o modo cauteloso (a redefinição em si nunca é barrada).
  await zerarEsperaDaConta(alvo.email as string);

  const login = await signInEmail(alvo.email as string, novaSenha);
  if (login.ok) await gravarSessao(login.sessionToken);
  return { ok: true };
}

export async function trocarSenhaAction(senhaAtual: string, novaSenha: string): Promise<AuthActionState> {
  if (!novaSenha || novaSenha.length < SENHA_MIN) {
    return { ok: false, error: `A senha precisa ter ao menos ${SENHA_MIN} caracteres.` };
  }
  if (novaSenha.length > SENHA_MAX) return { ok: false, error: MSG_SENHA_LONGA };
  const jar = await cookies();
  const sessionToken = jar.get(APP_SESSION_COOKIE)?.value;
  if (!sessionToken) return { ok: false, error: "Sessão expirada. Entre novamente." };

  const ip = await ipDoCliente();
  const regras = [{ chave: `trocar-senha-ip:${ip}`, limite: TROCAR_SENHA_POR_IP, janelaS: QUINZE_MINUTOS_S, ip }];
  if (await tentativaBloqueada(regras)) {
    return { ok: false, error: "Muitas tentativas. Aguarde alguns minutos e tente de novo." };
  }

  const r = await changePassword(sessionToken, senhaAtual, novaSenha);
  if (!r.ok) {
    if (r.status === 400 || r.status === 401) return { ok: false, error: "Senha atual incorreta." };
    logger.error({ code: r.code, status: r.status }, "[auth] trocarSenhaAction");
    return { ok: false, error: "Não foi possível trocar a senha agora." };
  }
  if (r.novaSessao) await gravarSessao(r.novaSessao);

  // O e-mail vem da sessão (a nova, se o Auth revogou a antiga); sem ele o
  // aviso cai, mas a troca já valeu — notificação é best-effort.
  const usuario = await getSessionUser(r.novaSessao ?? sessionToken).catch(() => null);
  if (usuario?.email) {
    void notificarSenhaAlterada({ email: usuario.email });
    await zerarEsperaDaConta(usuario.email);
  } else logger.warn("[auth] trocarSenhaAction: sem e-mail na sessão — aviso de senha alterada não enviado");
  return { ok: true };
}
