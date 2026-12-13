import { describe, it, expect, vi, afterEach } from "vitest";
import { COPIA_REGUARDAR_MS, copiaDesatualizada, guardarPaginasOffline, urlsParaGuardar } from "../copia";

/** T-250.5 (DECISÃO-83): cópia local da tela de saída vale 24 h; com sinal, o SW guarda as páginas dos lotes. */
describe("copiaDesatualizada", () => {
  const gerada = "2026-12-01T12:00:00.000Z";
  const t0 = Date.parse(gerada);
  it("até 24 h vale; depois, desatualizada", () => {
    expect(copiaDesatualizada(gerada, t0 + 24 * 3600_000)).toBe(false);
    expect(copiaDesatualizada(gerada, t0 + 24 * 3600_000 + 1)).toBe(true);
  });
  it("data ilegível conta como desatualizada (conservador)", () => {
    expect(copiaDesatualizada("x", t0)).toBe(true);
  });
});

describe("5b: urlsParaGuardar — sem pré-carga repetida", () => {
  const agora = 1_000_000_000;
  it("pula a página atual e as guardadas há menos de 10 min; guarda as outras", () => {
    const marcas = { "/saidas?usina=u&lote=b": agora - 9 * 60_000, "/saidas?usina=u&lote=c": agora - 11 * 60_000 };
    const urls = ["/saidas?usina=u&lote=a", "/saidas?usina=u&lote=b", "/saidas?usina=u&lote=c", "/saidas?usina=u&lote=d"];
    expect(COPIA_REGUARDAR_MS).toBe(10 * 60_000);
    expect(urlsParaGuardar(urls, "/saidas?usina=u&lote=a", agora, marcas)).toEqual(["/saidas?usina=u&lote=c", "/saidas?usina=u&lote=d"]);
  });
});

describe("guardarPaginasOffline", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("pede ao service worker para guardar as páginas", () => {
    const postMessage = vi.fn();
    vi.stubGlobal("navigator", { serviceWorker: { controller: { postMessage } } });
    expect(guardarPaginasOffline(["/saidas?usina=u&lote=a"])).toBe(true);
    expect(postMessage).toHaveBeenCalledWith({ type: "GUARDAR_PAGINAS", urls: ["/saidas?usina=u&lote=a"] });
  });
  it("sem service worker ativo não faz nada", () => {
    vi.stubGlobal("navigator", {});
    expect(guardarPaginasOffline(["/saidas"])).toBe(false);
  });
});

describe("limparMarcasCopia (T-262)", () => {
  it("apaga as marcas guardadas", async () => {
    const { gravarMarcasCopia, lerMarcasCopia, limparMarcasCopia } = await import("../copia");
    gravarMarcasCopia(["/saidas"], 1);
    expect(Object.keys(lerMarcasCopia())).toEqual(["/saidas"]);
    limparMarcasCopia();
    expect(lerMarcasCopia()).toEqual({});
  });
});
