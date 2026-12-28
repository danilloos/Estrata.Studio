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

/**
 * Motivos reconhecidos na `message` do Resend. LISTA FECHADA: o registro leva só o identificador, nunca a mensagem crua
 * (ela pode ecoar o endereço do destinatário). Mensagem fora da lista: sem motivo.
 */
const MOTIVOS_RESEND: { motivo: string; padrao: RegExp }[] = [
  { motivo: "so_envia_ao_proprio_email_em_teste", padrao: /only send testing emails|your own email address/i },
  { motivo: "chave_restrita", padrao: /restricted to only send|restricted_api_key|api key is restricted/i },
  { motivo: "chave_invalida", padrao: /api key is invalid|invalid api key|missing api key/i },
  { motivo: "dominio_nao_verificado", padrao: /domain is not verified|verify your domain/i },
];

/** Indícios de que quem respondeu foi a borda/proxy, não o Resend. LISTA FECHADA; nunca o corpo. */
const BORDA = /error code:\s*1010|just a moment|access denied/i;

/** Só identificador curto entra no registro: frase e endereço não passam. */
const IDENTIFICADOR = /^\w{1,40}$/;

function cabecalho(res: Response, nome: string): string | undefined {
  const v = res.headers?.get?.(nome);
  if (!v) return undefined;
  return v.replace(/[^\x20-\x7e]/g, "?").slice(0, 100);
}

/**
 * O que dizer no registro de uma recusa do Resend, sem dado pessoal: com o JSON do Resend, `code` (o `name`) e um
 * `motivo` da lista fechada; JSON sem `name` (não é o do Resend), `corpo: "json_sem_nome"`, os nomes dos campos e o
 * código do erro da borda; sem JSON, `corpo: "nao_json"`. Nos dois últimos, cabeçalhos úteis para achar quem respondeu e
 * um `indicio` da lista fechada. Nunca o corpo, nunca a mensagem, nunca endereço.
 */
async function diagnosticoDaRecusa(res: Response): Promise<Record<string, string>> {
  const texto = await res.text().catch(() => "");
  let json: Record<string, unknown> | null = null;
  try {
    const v: unknown = JSON.parse(texto);
    if (v && typeof v === "object" && !Array.isArray(v)) json = v as Record<string, unknown>;
  } catch {
    json = null;
  }
  const out: Record<string, string> = {};
  if (json) {
    const temNome = typeof json.name === "string";
    if (temNome) out.code = String(json.name).slice(0, 60);
    const alvo = `${temNome ? json.name : ""} ${typeof json.message === "string" ? json.message : ""}`;
    const achado = MOTIVOS_RESEND.find((m) => m.padrao.test(alvo));
    if (achado) out.motivo = achado.motivo;
    if (temNome) return out;
    out.campos = Object.keys(json).filter((k) => IDENTIFICADOR.test(k)).slice(0, 12).join(",");
    for (const k of ["error_code", "error_name"]) {
      const v = String(json[k] ?? "");
      if (IDENTIFICADOR.test(v)) out[k] = v;
    }
  }
  out.corpo = json ? "json_sem_nome" : "nao_json";
  const extras: [string, string | undefined][] = [
    ["content_type", cabecalho(res, "content-type")],
    ["server", cabecalho(res, "server")],
    ["cf_ray", cabecalho(res, "cf-ray")],
    ["cf_mitigated", cabecalho(res, "cf-mitigated")],
  ];
  for (const [k, v] of extras) if (v) out[k] = v;
  if (BORDA.test(texto)) out.indicio = "bloqueio_de_borda";
  else if (texto.trimStart().startsWith("<")) out.indicio = "pagina_html";
  return out;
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
        // Explícito e estável (só o nome do produto): sem ele o fetch do Node manda o genérico "node", e a borda do
        // provedor pode recusar pedido assim. Nenhum dado da instalação aqui.
        "User-Agent": NOME_PRODUTO,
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
      logger.error(
        { status: res.status, ...(await diagnosticoDaRecusa(res)), subject: input.subject },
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
