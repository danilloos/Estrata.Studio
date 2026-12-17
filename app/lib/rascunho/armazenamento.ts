/**
 * Rascunho automático no aparelho (só `localStorage`; nunca vai ao servidor).
 *
 * - Chave = usuário + cliente + obra + formulário + alvo: quem entrar depois no mesmo aparelho não lê.
 * - Validade até o fim do dia seguinte ao do ÚLTIMO salvamento (`validade.ts`); vencido é apagado na leitura e na
 *   varredura (`varrerRascunhosVencidos`, chamada quando o app abre, por qualquer usuário).
 * - `RASCUNHO_VERSAO`: formato do corpo. Rascunho de outro formato é descartado.
 * - Todo acesso em try/catch: armazenamento indisponível (modo privado, cota cheia) = sem rascunho, sem erro.
 * - Nenhum conteúdo do rascunho vai a log.
 */

import { rascunhoVencido } from "./validade";

export const RASCUNHO_VERSAO = 1;

const PREFIXO = "estrata.rascunho.";

export type FormularioRascunho = "dosagem" | "nc" | "descarga" | "aplicacao" | "saida" | "ensaio_campo" | "obra" | "usuario";

export interface ContextoRascunho {
  userId: string;
  clienteId: string;
  obraId: string;
}

export interface Rascunho {
  salvoEm: number;
  valores: Record<string, unknown>;
}

export function chaveRascunho(ctx: ContextoRascunho, form: FormularioRascunho, alvo: string | null): string {
  return `${PREFIXO}${ctx.userId}.${ctx.clienteId}.${ctx.obraId}.${form}.${alvo ?? "novo"}`;
}

function armazenamento(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Chaves de rascunho (copia antes de apagar: apagar muda o índice). */
function chavesDeRascunho(s: Storage): string[] {
  const chaves: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(PREFIXO)) chaves.push(k);
  }
  return chaves;
}

function lerCorpo(bruto: string | null): Rascunho | null {
  if (!bruto) return null;
  try {
    const c = JSON.parse(bruto) as { v?: unknown; salvoEm?: unknown; valores?: unknown };
    if (c.v !== RASCUNHO_VERSAO || typeof c.salvoEm !== "number" || !c.valores || typeof c.valores !== "object") return null;
    return { salvoEm: c.salvoEm, valores: c.valores as Record<string, unknown> };
  } catch {
    return null;
  }
}

const vencido = (r: Rascunho, agora: number) => rascunhoVencido(r.salvoEm, agora);

function remover(s: Storage, chave: string): void {
  try {
    s.removeItem(chave);
  } catch {
    // armazenamento bloqueado: nada a apagar
  }
}

export function lerRascunho(ctx: ContextoRascunho, form: FormularioRascunho, alvo: string | null, agora: number = Date.now()): Rascunho | null {
  const s = armazenamento();
  if (!s) return null;
  const chave = chaveRascunho(ctx, form, alvo);
  try {
    const bruto = s.getItem(chave);
    if (bruto === null) return null;
    const r = lerCorpo(bruto);
    if (!r || vencido(r, agora)) {
      remover(s, chave);
      return null;
    }
    return r;
  } catch {
    return null;
  }
}

export function gravarRascunho(
  ctx: ContextoRascunho,
  form: FormularioRascunho,
  alvo: string | null,
  valores: Record<string, unknown>,
  agora: number = Date.now()
): boolean {
  const s = armazenamento();
  if (!s) return false;
  try {
    s.setItem(chaveRascunho(ctx, form, alvo), JSON.stringify({ v: RASCUNHO_VERSAO, salvoEm: agora, valores }));
    return true;
  } catch {
    return false; // cota cheia ou modo privado: o formulário segue sem rascunho
  }
}

export function apagarRascunho(ctx: ContextoRascunho, form: FormularioRascunho, alvo: string | null): void {
  const s = armazenamento();
  if (s) remover(s, chaveRascunho(ctx, form, alvo));
}

/** Apaga rascunho vencido, de formato antigo ou ilegível, de qualquer usuário. Devolve quantos apagou. */
export function varrerRascunhosVencidos(agora: number = Date.now()): number {
  const s = armazenamento();
  if (!s) return 0;
  let apagados = 0;
  try {
    for (const chave of chavesDeRascunho(s)) {
      const r = lerCorpo(s.getItem(chave));
      if (!r || vencido(r, agora)) {
        remover(s, chave);
        apagados++;
      }
    }
  } catch {
    // armazenamento bloqueado: nada a varrer
  }
  return apagados;
}

/** "Sair": apaga os rascunhos DAQUELE usuário. Usuário desconhecido: não apaga nada (ninguém apaga o rascunho de outra pessoa). */
export function apagarRascunhosDoUsuario(userId: string | null): void {
  const s = armazenamento();
  if (!s || !userId) return;
  try {
    const prefixo = `${PREFIXO}${userId}.`;
    for (const chave of chavesDeRascunho(s)) if (chave.startsWith(prefixo)) remover(s, chave);
  } catch {
    // armazenamento bloqueado: nada a apagar
  }
}
