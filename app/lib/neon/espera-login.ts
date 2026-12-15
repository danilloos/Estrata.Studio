import "server-only";

import { createHash, createHmac } from "node:crypto";
import { logger } from "@/lib/logger";
import { adminSql } from "@/lib/supabase-admin";

/**
 * Espera crescente nas tentativas de senha, por CONTA e por LUGAR de origem (migration 0188). Sem bloqueio de conta:
 * a espera tem teto de 15 minutos e some sozinha. Quem erra de propósito é barrado no lugar dele (par conta + lugar);
 * o dono da conta, de outro lugar, entra normalmente; e 50 falhas por dia somando todos os lugares ligam um modo
 * cauteloso da conta (lugar sem sucesso nos últimos 30 dias espera 15 minutos a cada falha). Tudo isso mora no banco
 * (vale nas duas instalações, sobrevive a reinício) e é invisível para quem usa: a mensagem é sempre a mesma.
 *
 * Privacidade: o banco só recebe hashes (HMAC-SHA256 com `CONTA_EMAIL_PEPPER`, o mesmo segredo que já protege o
 * e-mail das contas canceladas, com prefixo próprio para conta e para lugar). Nem e-mail nem IP vão ao banco ou ao
 * log. O banco não consulta usuário: e-mail cadastrado e inexistente têm exatamente a mesma história.
 *
 * Falha do banco libera (a espera é uma camada a mais; os limites por minuto de `tentativas.ts` seguem valendo).
 */

const SEM_LUGAR = "desconhecido";

function v4Valido(s: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  return Boolean(m) && m!.slice(1).every((o) => Number(o) <= 255);
}

/** Primeiros 4 blocos (64 bits) de um IPv6, ou null se não for um IPv6 válido. */
function prefixo64(s: string): string | null {
  if (!/^[0-9a-f:]+$/i.test(s) || s.includes(":::")) return null;
  const partes = s.split("::");
  if (partes.length > 2) return null;
  const cabeca = partes[0] ? partes[0].split(":") : [];
  const cauda = partes.length === 2 && partes[1] ? partes[1].split(":") : [];
  let blocos: string[];
  if (partes.length === 2) {
    const falta = 8 - cabeca.length - cauda.length;
    if (falta < 1) return null;
    blocos = [...cabeca, ...Array(falta).fill("0"), ...cauda];
  } else {
    blocos = cabeca;
  }
  if (blocos.length !== 8 || blocos.some((b) => !/^[0-9a-f]{1,4}$/i.test(b))) return null;
  return `v6:${blocos.slice(0, 4).map((b) => parseInt(b, 16).toString(16)).join(":")}`;
}

/**
 * O "lugar" de quem chama, a partir do IP que `ipDoCliente()` devolve. IPv4 vale por inteiro; IPv4 dentro de IPv6
 * (`::ffff:a.b.c.d`) vira o IPv4; IPv6 é agrupado pelo prefixo /64, porque quem tem uma rede IPv6 recebe um /64
 * inteiro (2^64 endereços) e trocar de endereço dentro dele não pode valer como "outro lugar". IP desconhecido ou
 * ilegível conta como um lugar só.
 */
export function lugarDoIp(ip: string): string {
  const s = (ip ?? "").trim().split("%")[0].toLowerCase();
  if (!s || s === SEM_LUGAR) return SEM_LUGAR;
  if (v4Valido(s)) return s;
  const mapeado = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (mapeado) return v4Valido(mapeado[1]) ? mapeado[1] : SEM_LUGAR;
  return prefixo64(s) ?? SEM_LUGAR;
}

let avisouSemSegredo = false;

function hash(dominio: "conta" | "lugar", valor: string): string {
  const entrada = `${dominio}:${valor}`;
  const segredo = process.env.CONTA_EMAIL_PEPPER;
  if (segredo) return createHmac("sha256", segredo).update(entrada).digest("hex");
  if (!avisouSemSegredo) {
    avisouSemSegredo = true;
    logger.warn("[auth] espera de login: CONTA_EMAIL_PEPPER ausente, usando SHA-256 simples (o IP fica fácil de adivinhar por força bruta)");
  }
  return createHash("sha256").update(entrada).digest("hex");
}

function chaves(email: string, ip: string): [string, string] {
  return [hash("conta", email.trim().toLowerCase()), hash("lugar", lugarDoIp(ip))];
}

function segundos(linha: unknown): number {
  const s = Number((linha as { s?: unknown } | undefined)?.s);
  return Number.isFinite(s) && s > 0 ? Math.floor(s) : 0;
}

/** Segundos que faltam para a próxima tentativa deste e-mail, vinda deste lugar, valer (0 = livre). Só lê. */
export async function esperaLoginRestanteS(email: string, ip: string): Promise<number> {
  try {
    const [conta, lugar] = chaves(email, ip);
    const [linha] = await adminSql()`select public.espera_login_restante(${conta}, ${lugar}) as s`;
    return segundos(linha);
  } catch (err) {
    logger.warn({ err }, "[auth] espera de login: banco indisponível ao consultar, seguindo sem espera");
    return 0;
  }
}

/** A senha estava errada: soma uma falha do par (conta, lugar) e devolve a nova espera em segundos (0 nas três primeiras). */
export async function registrarFalhaDeSenha(email: string, ip: string): Promise<number> {
  try {
    const [conta, lugar] = chaves(email, ip);
    const [linha] = await adminSql()`select public.espera_login_falha(${conta}, ${lugar}) as s`;
    return segundos(linha);
  } catch (err) {
    logger.warn({ err }, "[auth] espera de login: banco indisponível ao registrar falha");
    return 0;
  }
}

/** Entrou: zera o par (conta, lugar) e guarda o lugar como conhecido da conta (30 dias). */
export async function registrarSucessoDeLogin(email: string, ip: string): Promise<void> {
  try {
    const [conta, lugar] = chaves(email, ip);
    await adminSql()`select public.espera_login_sucesso(${conta}, ${lugar})`;
  } catch (err) {
    logger.warn({ err }, "[auth] espera de login: banco indisponível ao registrar sucesso");
  }
}

/** Troca ou redefinição de senha concluída: zera todos os pares da conta e o modo cauteloso. */
export async function zerarEsperaDaConta(email: string): Promise<void> {
  try {
    const [conta] = chaves(email, SEM_LUGAR);
    await adminSql()`select public.espera_login_zerar_conta(${conta})`;
  } catch (err) {
    logger.warn({ err }, "[auth] espera de login: banco indisponível ao zerar a conta");
  }
}

/** "Tente de novo em N segundos/minutos." Minutos arredondados para cima; nunca o número de tentativas. */
export function fraseDeEspera(segundosDeEspera: number): string {
  const s = Math.max(1, Math.ceil(segundosDeEspera));
  if (s < 60) return `Tente de novo em ${s} ${s === 1 ? "segundo" : "segundos"}.`;
  const min = Math.ceil(s / 60);
  return `Tente de novo em ${min} ${min === 1 ? "minuto" : "minutos"}.`;
}
