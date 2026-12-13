/**
 * Relógio corrigido por âncora do servidor (T-61.1 — LWW hardening).
 *
 * O LWW dos updates offline (ADR-002 D3) compara `client_updated_at` do
 * client contra `client_updated_at` persistido no server. Relógio de
 * cliente adiantado/atrasado distorce a arbitragem. Correção: o drain do
 * sync lê `serverNow` de CADA resposta do `/api/sync` e persiste o offset
 * local; `getCorrectedNow()` devolve a hora local somada ao offset.
 *
 * Armazenamento: `localStorage` (chave única, valor "offsetMs|collectedAt").
 * `clearOfflineData()` NÃO limpa o offset de propósito — é metadado de
 * relógio, não dado da obra (sobrevive ao logout inofensivamente).
 *
 * Fallback: sem âncora (1º uso 100% offline) → offset 0 (hora local crua,
 * mesma exposição de antes do hardening).
 */

const STORAGE_KEY = "pavicycle.clock.offset";

interface ClockAnchor {
  offsetMs: number;
  /** Epoch ms do momento da coleta — para diagnóstico/TTL futuro. */
  collectedAt: number;
}

function readAnchor(): ClockAnchor | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const [offsetMs, collectedAt] = raw.split("|").map(Number);
    if (!Number.isFinite(offsetMs) || !Number.isFinite(collectedAt)) {
      return null;
    }
    return { offsetMs, collectedAt };
  } catch {
    return null; // localStorage bloqueado (privacy mode)
  }
}

/**
 * Registra a âncora a partir do `serverNow` de uma resposta do /api/sync.
 * Chamado a cada resposta — o offset converge para o valor fresco.
 */
export function recordServerNow(serverNow: string): void {
  if (typeof localStorage === "undefined") return;
  const serverMs = Date.parse(serverNow);
  if (!Number.isFinite(serverMs)) return;
  const offsetMs = serverMs - Date.now();
  try {
    localStorage.setItem(
      STORAGE_KEY,
      `${Math.round(offsetMs)}|${Date.now()}`
    );
  } catch {
    // localStorage bloqueado — offset fica só nesta sessão via cache memo.
    memoOffset = offsetMs;
  }
}

let memoOffset: number | null = null;

/** Offset atual (âncora persistida > memo da sessão > 0). */
export function getClockOffsetMs(): number {
  const anchor = readAnchor();
  if (anchor) return anchor.offsetMs;
  return memoOffset ?? 0;
}

/** Hora corrigida de "agora" (epoch ms). */
export function getCorrectedNow(): number {
  return Date.now() + getClockOffsetMs();
}

/** ISO timestamp corrigido — usar em `baseOp()` (createdAt da fila). */
export function getCorrectedNowIso(): string {
  return new Date(getCorrectedNow()).toISOString();
}

/** Testes: reset do estado do módulo. */
export function __resetClockForTests(): void {
  memoOffset = null;
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}
