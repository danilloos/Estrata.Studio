/**
 * T-214 C-10 — pede ao service worker que apague o cache de páginas (HTML
 * autenticado com dado da obra). Chamado ao chegar em /login: sem sessão
 * válida (logout ou sessão expirada) nada daquilo deve abrir offline.
 * Sem SW ativo não há o que limpar.
 */
export function pedirLimpezaCachePaginas(): void {
  if (typeof navigator === "undefined") return;
  navigator.serviceWorker?.controller?.postMessage({ type: "LIMPAR_CACHE" });
}
