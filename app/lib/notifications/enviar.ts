import "server-only";
import { z } from "@/lib/zod";
import { logger } from "@/lib/logger";
import { NOME_PRODUTO } from "@/lib/brand";
import { configSmtp, enviarPorSmtp } from "./smtp";

/**
 * Envio de e-mail transacional. Dois motores, escolhidos por configuração:
 *
 *  - Resend (HTTP): `RESEND_API_KEY`. É o motor da instalação hospedada e não mudou.
 *  - SMTP (`nodemailer`): `SMTP_HOST` (e `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_SECURE`). Para servidor próprio.
 *
 * Regra de escolha (`escolherMotor`): só um motor configurado, vale esse. Os dois configurados: vale o Resend,
 * para a instalação hospedada nunca mudar de comportamento; `EMAIL_MOTOR=smtp` (ou `resend`) escolhe à mão, e só vale
 * se esse motor está configurado. Nenhum configurado: no-op com log, e o convite continua devolvendo o link ao
 * administrador (`lib/admin/_shared.ts`).
 *
 * Inclui os eventos de negócio (perfil alterado, obra atribuída, acesso cancelado), o convite de usuário, a recuperação
 * de senha e "senha alterada": o serviço de login não envia e-mail nenhum, tudo sai por aqui.
 *
 * **Guard de env**: sem motor, `sendSystemEmail` vira no-op (feature opcional degrada, não derruba a action que a
 * chamou). Em `NODE_ENV=production` a ausência é log de `error` (vira alerta) e `/admin/usuarios` mostra aviso via
 * `emailConfigurado()`. Em dev/teste segue `warn`.
 *
 * Server-only: nenhuma credencial chega ao bundle do client.
 */

/**
 * Remetente: o nome vem da marca; o endereço, de `EMAIL_REMETENTE`. Com o Resend, o domínio do endereço precisa estar
 * verificado lá. Lido a cada envio, não na carga do módulo. Em produção a variável é obrigatória (sem ela não há
 * endereço da instalação a usar: `remetente()` devolve null e o envio vira erro de configuração); em dev/teste vale um
 * endereço neutro de exemplo. Vale para os dois motores.
 */
const EMAIL_REMETENTE_DEV = "nao-responda@exemplo.com.br";

function remetente(): string | null {
  const configurado = process.env.EMAIL_REMETENTE?.trim();
  if (configurado) return `${NOME_PRODUTO} <${configurado}>`;
  return process.env.NODE_ENV === "production" ? null : `${NOME_PRODUTO} <${EMAIL_REMETENTE_DEV}>`;
}

/**
 * Endereço de resposta (`EMAIL_RESPONDER_PARA`, opcional): vira `reply_to` no Resend e `replyTo` no SMTP. Lido a cada
 * envio. Vazio: nada muda. Preenchido mas inválido: o campo não vai, o aviso não repete o valor e o e-mail sai.
 */
function responderPara(): string | undefined {
  const valor = process.env.EMAIL_RESPONDER_PARA?.trim();
  if (!valor) return undefined;
  if (z.string().email().safeParse(valor).success) return valor;
  logger.warn("[notifications] EMAIL_RESPONDER_PARA não é um e-mail válido — e-mail enviado sem endereço de resposta");
  return undefined;
}

export interface SystemEmailInput {
  to: string;
  subject: string;
  html: string;
  /** Alternativa em texto puro (vem de `renderEmailShell`). Vai nos dois motores quando existe. */
  text?: string;
}

export type MotorEmail = "resend" | "smtp";

/** Qual motor a configuração liga. Null se nenhum. Ver a regra no comentário do módulo. */
export function escolherMotor(env: Record<string, string | undefined> = process.env): MotorEmail | null {
  const resend = Boolean(env.RESEND_API_KEY);
  const smtp = configSmtp(env) !== null;
  const pedido = env.EMAIL_MOTOR?.trim().toLowerCase();
  if (pedido === "smtp") return smtp ? "smtp" : null;
  if (pedido === "resend") return resend ? "resend" : null;
  if (resend) return "resend";
  if (smtp) return "smtp";
  return null;
}

/** Só a presença da configuração — nunca o valor. */
export function emailConfigurado(): boolean {
  return escolherMotor() !== null && remetente() !== null;
}

/** Teto da chamada ao Resend: um provedor lento não pode prender a server action. */
const RESEND_TIMEOUT_MS = 10_000;

/**
 * Envia o e-mail. Devolve `true` só quando o motor aceitou; `false` em qualquer outro caso (sem motor, recusa, rede,
 * timeout). Nunca lança — quem precisa do resultado real (convite) lê o booleano; os demais ignoram.
 */
export async function sendSystemEmail(input: SystemEmailInput): Promise<boolean> {
  const motor = escolherMotor();
  if (!motor) {
    const log = process.env.NODE_ENV === "production" ? logger.error : logger.warn;
    // Nunca o destinatário no log (T-181): e-mail + assunto já é dado pessoal com contexto.
    log.call(
      logger,
      { subject: input.subject },
      "[notifications] nenhum motor de e-mail configurado (RESEND_API_KEY ou SMTP_HOST) — e-mail não enviado (no-op)"
    );
    return false;
  }

  const from = remetente();
  if (!from) {
    logger.error(
      { subject: input.subject },
      "[notifications] EMAIL_REMETENTE ausente em produção — e-mail não enviado: defina o endereço remetente da instalação (com o Resend, domínio verificado lá). Ver docs/configuracao.md, seção 4"
    );
    return false;
  }

  const replyTo = responderPara();
  if (motor === "smtp") return enviarPorSmtp(configSmtp()!, from, input, replyTo);

  const apiKey = process.env.RESEND_API_KEY as string;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: input.to,
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
      signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
    });

    if (!res.ok) {
      // Só o código do erro (`name` do JSON do Resend): a `message` pode
      // ecoar o endereço do destinatário.
      const code = await res
        .text()
        .then((t) => (JSON.parse(t) as { name?: string }).name)
        .catch(() => undefined);
      logger.error(
        { status: res.status, code, subject: input.subject },
        "[notifications] Resend recusou o envio"
      );
      return false;
    }
    return true;
  } catch (err) {
    // Notificação é best-effort — nunca deixa a action que disparou o
    // e-mail falhar por causa de um problema de rede/Resend.
    logger.error({ err, subject: input.subject }, "[notifications] falha ao enviar e-mail");
    return false;
  }
}
