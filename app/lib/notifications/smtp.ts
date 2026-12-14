import "server-only";
import nodemailer from "nodemailer";
import { logger } from "@/lib/logger";

/**
 * Motor de e-mail por SMTP (servidor próprio). Configuração por variáveis: `SMTP_HOST` (liga o motor),
 * `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`. O remetente e a escolha do motor ficam em `enviar.ts`.
 */

export interface ConfigSmtp {
  host: string;
  port: number;
  /** TLS implícito (porta 465). Falso: a conexão sobe para TLS por STARTTLS quando o servidor oferece. */
  secure: boolean;
  auth: { user: string; pass: string } | undefined;
}

type Env = Record<string, string | undefined>;

/** Lê a configuração SMTP do ambiente. Null sem `SMTP_HOST`. Porta inválida cai no padrão (587, ou 465 com TLS implícito). */
export function configSmtp(env: Env = process.env): ConfigSmtp | null {
  const host = env.SMTP_HOST?.trim();
  if (!host) return null;
  const secure = /^(1|true)$/i.test(env.SMTP_SECURE?.trim() ?? "");
  const porta = Number(env.SMTP_PORT?.trim());
  const port = Number.isInteger(porta) && porta > 0 && porta <= 65535 ? porta : secure ? 465 : 587;
  const user = env.SMTP_USER?.trim();
  const pass = env.SMTP_PASS;
  return { host, port, secure, auth: user && pass ? { user, pass } : undefined };
}

/** Teto de cada etapa da conversa SMTP: um servidor lento não pode prender a server action. */
const SMTP_TIMEOUT_MS = 10_000;

/**
 * Envia por SMTP. Devolve `true` só quando o servidor aceitou a mensagem; `false` em qualquer outro caso.
 * Nunca lança. O log leva só o código do erro, nunca o destinatário nem a mensagem do servidor (que pode ecoá-lo).
 */
export async function enviarPorSmtp(
  cfg: ConfigSmtp,
  from: string,
  input: { to: string; subject: string; html: string; text?: string },
  replyTo?: string
): Promise<boolean> {
  let transporte: ReturnType<typeof nodemailer.createTransport> | null = null;
  try {
    transporte = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: cfg.auth,
      connectionTimeout: SMTP_TIMEOUT_MS,
      greetingTimeout: SMTP_TIMEOUT_MS,
      socketTimeout: SMTP_TIMEOUT_MS,
    });
    await transporte.sendMail({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      ...(input.text ? { text: input.text } : {}),
      ...(replyTo ? { replyTo } : {}),
    });
    return true;
  } catch (err) {
    const e = err as { code?: string; responseCode?: number };
    logger.error(
      { code: e.code, responseCode: e.responseCode, subject: input.subject },
      "[notifications] SMTP recusou ou falhou no envio"
    );
    return false;
  } finally {
    transporte?.close();
  }
}
