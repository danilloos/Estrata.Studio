/**
 * T-214 C-10 — o cliente pede ao service worker para limpar o cache de
 * páginas (logout e chegada em /login = sem sessão válida).
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { pedirLimpezaCachePaginas } from "../sw_limpar";

afterEach(() => vi.unstubAllGlobals());

describe("pedirLimpezaCachePaginas", () => {
  it("envia LIMPAR_CACHE ao SW que controla a página", () => {
    const postMessage = vi.fn();
    vi.stubGlobal("navigator", { serviceWorker: { controller: { postMessage } } });
    pedirLimpezaCachePaginas();
    expect(postMessage).toHaveBeenCalledWith({ type: "LIMPAR_CACHE" });
  });

  it("não falha sem service worker ou sem controller", () => {
    vi.stubGlobal("navigator", {});
    expect(() => pedirLimpezaCachePaginas()).not.toThrow();
    vi.stubGlobal("navigator", { serviceWorker: { controller: null } });
    expect(() => pedirLimpezaCachePaginas()).not.toThrow();
  });
});
