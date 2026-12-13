import { describe, it, expect, afterEach } from "vitest";
import { resolveMapTilerKey, maptilerStyleUrl } from "../maptiler";

/**
 * T-149 — resolução da MapTiler key: mapa funcionava local (dev lê
 * process.env direto) e ficava quebrado em produção (Docker build não
 * recebia a env var, bundle congelava `undefined` pra sempre). Fix:
 * resolver na CHAMADA, priorizando `window.__MAPTILER_KEY__` (injetado em
 * runtime por app/layout.tsx) sobre `process.env` (fallback dev/test/SSR).
 */

const originalEnv = process.env.NEXT_PUBLIC_MAPTILER_KEY;

afterEach(() => {
  process.env.NEXT_PUBLIC_MAPTILER_KEY = originalEnv;
  delete window.__MAPTILER_KEY__;
});

describe("resolveMapTilerKey", () => {
  it("prioriza window.__MAPTILER_KEY__ sobre process.env (produção)", () => {
    window.__MAPTILER_KEY__ = "chave-runtime";
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "chave-build-time";
    expect(resolveMapTilerKey()).toBe("chave-runtime");
  });

  it("cai para process.env quando window.__MAPTILER_KEY__ ausente (dev/test)", () => {
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "chave-dev";
    expect(resolveMapTilerKey()).toBe("chave-dev");
  });

  it("retorna string vazia quando nenhuma fonte tem valor", () => {
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "";
    expect(resolveMapTilerKey()).toBe("");
  });

  it("window.__MAPTILER_KEY__ vazio cai para process.env (não trava em string vazia)", () => {
    window.__MAPTILER_KEY__ = "";
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "chave-dev";
    expect(resolveMapTilerKey()).toBe("chave-dev");
  });
});

describe("maptilerStyleUrl", () => {
  it("monta a URL de estilo com a key resolvida", () => {
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "minha-chave";
    expect(maptilerStyleUrl("streets-v2")).toBe(
      "https://api.maptiler.com/maps/streets-v2/style.json?key=minha-chave"
    );
    expect(maptilerStyleUrl("hybrid")).toBe(
      "https://api.maptiler.com/maps/hybrid/style.json?key=minha-chave"
    );
  });

  it("retorna null sem key (aciona o fallback de UI dos componentes)", () => {
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "";
    expect(maptilerStyleUrl("streets-v2")).toBeNull();
  });
});

// Onda 4: o endereço do estilo pode vir da configuração (servidor próprio). Padrão: o do MapTiler, quando há chave.
describe("maptilerStyleUrl — estilo por configuração", () => {
  const ESTILO = "https://mapas.exemplo.com.br/estilo.json";
  const HIBRIDO = "https://mapas.exemplo.com.br/satelite.json";

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_MAPA_ESTILO_URL;
    delete process.env.NEXT_PUBLIC_MAPA_ESTILO_HIBRIDO_URL;
    delete process.env.MAPA_ESTILO_URL;
    delete process.env.MAPA_ESTILO_HIBRIDO_URL;
    delete window.__MAPA_ESTILO_URL__;
    delete window.__MAPA_ESTILO_HIBRIDO_URL__;
  });

  it("sem estilo configurado e com chave: URL do MapTiler, igual a antes (caminho hospedado)", () => {
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "k";
    expect(maptilerStyleUrl("streets-v2")).toBe("https://api.maptiler.com/maps/streets-v2/style.json?key=k");
    expect(maptilerStyleUrl("hybrid")).toBe("https://api.maptiler.com/maps/hybrid/style.json?key=k");
  });

  it("sem estilo e sem chave: null (aviso de mapa não configurado)", () => {
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "";
    expect(maptilerStyleUrl("streets-v2")).toBeNull();
    expect(maptilerStyleUrl("hybrid")).toBeNull();
  });

  it("estilo configurado vale sem chave, e vence a chave quando as duas existem", () => {
    process.env.NEXT_PUBLIC_MAPA_ESTILO_URL = ESTILO;
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "";
    expect(maptilerStyleUrl("streets-v2")).toBe(ESTILO);
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "k";
    expect(maptilerStyleUrl("streets-v2")).toBe(ESTILO);
  });

  it("híbrido: usa o estilo híbrido próprio; sem ele, o mesmo estilo base", () => {
    process.env.NEXT_PUBLIC_MAPA_ESTILO_URL = ESTILO;
    expect(maptilerStyleUrl("hybrid")).toBe(ESTILO);
    process.env.NEXT_PUBLIC_MAPA_ESTILO_HIBRIDO_URL = HIBRIDO;
    expect(maptilerStyleUrl("hybrid")).toBe(HIBRIDO);
    expect(maptilerStyleUrl("streets-v2")).toBe(ESTILO);
  });

  it("a variável do servidor (MAPA_ESTILO_URL, sem prefixo) também vale, para o middleware ler em execução", () => {
    process.env.MAPA_ESTILO_URL = ESTILO;
    expect(maptilerStyleUrl("streets-v2")).toBe(ESTILO);
  });

  it("a injeção do navegador (window.__MAPA_ESTILO_URL__) vence o ambiente", () => {
    process.env.NEXT_PUBLIC_MAPA_ESTILO_URL = ESTILO;
    window.__MAPA_ESTILO_URL__ = "https://outro.exemplo.com.br/e.json";
    expect(maptilerStyleUrl("streets-v2")).toBe("https://outro.exemplo.com.br/e.json");
  });

  it("valor que não é http(s) é ignorado (cai na chave ou no aviso)", () => {
    process.env.NEXT_PUBLIC_MAPA_ESTILO_URL = "javascript:alert(1)";
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "";
    expect(maptilerStyleUrl("streets-v2")).toBeNull();
    process.env.NEXT_PUBLIC_MAPA_ESTILO_URL = "nao-e-url";
    process.env.NEXT_PUBLIC_MAPTILER_KEY = "k";
    expect(maptilerStyleUrl("streets-v2")).toBe("https://api.maptiler.com/maps/streets-v2/style.json?key=k");
  });
});
