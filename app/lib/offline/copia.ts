/**
 * Cópia local da tela de saída (T-250 fatia 5, DECISÃO-83). A cópia são as próprias páginas `/saidas`
 * guardadas pelo service worker (network-first): com sinal, cada visita atualiza; a tela da usina também
 * pede ao SW as páginas dos lotes abertos. A página traz a hora em que foi gerada no servidor; a cópia
 * com mais de 24 h mostra "dados desatualizados" e a saída grava com pendência.
 */
import { COPIA_LOCAL_VALIDADE_MS } from "@/lib/carga/status";

/** A cópia gerada em `geradoEmIso` passou de 24 h em `agoraMs`? Data ilegível conta como velha. */
export function copiaDesatualizada(geradoEmIso: string, agoraMs: number): boolean {
  const t = Date.parse(geradoEmIso);
  return !Number.isFinite(t) || agoraMs - t > COPIA_LOCAL_VALIDADE_MS;
}

/** 5b: página guardada há menos que isto não é buscada de novo (evita pré-carga a cada visita/volta da rede). */
export const COPIA_REGUARDAR_MS = 10 * 60_000;
const CHAVE_MARCAS = "pavicycle.copia.guardadas";

/** URLs a guardar agora: sem a página atual (o próprio SW já a guarda) e sem as guardadas há < 10 min. */
export function urlsParaGuardar(urls: string[], atual: string, agoraMs: number, marcas: Record<string, number>): string[] {
  return urls.filter((u) => u !== atual && !(agoraMs - (marcas[u] ?? -Infinity) < COPIA_REGUARDAR_MS));
}

/** Marcas de quando cada página foi pedida ao SW (localStorage; bloqueado = sem marcas). */
export function lerMarcasCopia(): Record<string, number> {
  try {
    const bruto = localStorage.getItem(CHAVE_MARCAS);
    const v = bruto ? (JSON.parse(bruto) as unknown) : null;
    return v && typeof v === "object" ? (v as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function gravarMarcasCopia(urls: string[], agoraMs: number): void {
  try {
    const marcas = { ...lerMarcasCopia() };
    for (const u of urls) marcas[u] = agoraMs;
    localStorage.setItem(CHAVE_MARCAS, JSON.stringify(marcas));
  } catch {
    // localStorage bloqueado: a próxima visita pede de novo
  }
}

/** Pede ao service worker para guardar as páginas (só `/saidas`, o SW filtra de novo). */
export function guardarPaginasOffline(urls: string[]): boolean {
  const controller = typeof navigator !== "undefined" ? navigator.serviceWorker?.controller : undefined;
  if (!controller) return false;
  controller.postMessage({ type: "GUARDAR_PAGINAS", urls });
  return true;
}

/** T-262: logout manual apaga as marcas da cópia local (as páginas guardadas saem com `limparCachesOffline`). */
export function limparMarcasCopia(): void {
  try {
    localStorage.removeItem(CHAVE_MARCAS);
  } catch {
    // localStorage bloqueado: nada a apagar
  }
}
