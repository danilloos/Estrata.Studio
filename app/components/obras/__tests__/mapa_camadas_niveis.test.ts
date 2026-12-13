import { describe, it, expect, vi } from "vitest";
import {
  CAMADAS_OBRA_CLICAVEIS, CAMADA_NIVEL_TOQUE, EXPR_DESLOCAMENTO, adicionarCamadasNiveis, adicionarCamadasObras,
  aplicarNivel, aplicarVista, caixaDoNivel, duracaoCamera, enquadrar, folgaBase, opacidadeObras, OPACIDADE_PROVISORIA,
  FOLGA_EXTRA_RODAPE_PX, MARGEM_UTIL_MIN_PX, PADDING_BASE_PX, PADDING_LATERAL_PX, PADDING_TOPO_PX,
} from "../mapa_camadas";
import { niveisParaGeoJson } from "@/lib/domain/obra/hierarquia";
import { NIVEIS, OBRAS_N } from "./_fixtura_niveis";

const VAZIO = { type: "FeatureCollection" as const, features: [] };
type Spec = { id: string; type: string; filter?: unknown; layout?: Record<string, unknown>; paint?: Record<string, unknown> };

/** Roda `fn` com `matchMedia` que só confirma as consultas aceitas por `ativa`. */
function comMedia(ativa: (q: string) => boolean, fn: () => void) {
  const original = window.matchMedia;
  window.matchMedia = ((q: string) => ({ matches: ativa(q) })) as never;
  try {
    fn();
  } finally {
    window.matchMedia = original;
  }
}
const SEM_MEDIA = () => false;

function mapa(opts: { glifos?: boolean } = {}) {
  const camadas = new Map<string, Spec>();
  const m = {
    hasImage: () => true, addImage: vi.fn(), addSource: vi.fn(),
    addLayer: vi.fn((l: Spec) => { camadas.set(l.id, l); }),
    getLayer: (id: string) => (camadas.has(id) ? { id } : undefined),
    setLayoutProperty: vi.fn(),
    getStyle: () => (opts.glifos ? { glyphs: "https://x/{fontstack}/{range}.pbf", layers: [] } : { layers: [] }),
    fitBounds: vi.fn(),
  };
  return { m, spec: (id: string) => camadas.get(id)! };
}

describe("T-281 camadas de obra por tipo (desenho §5.6c)", () => {
  it("linha usa deslocamento e largura das propriedades; o tracejado é outra camada com filtro e dasharray", () => {
    const { m, spec } = mapa();
    adicionarCamadasObras(m as never, VAZIO, null);
    expect(spec("obras-linha").paint!["line-offset"]).toEqual(EXPR_DESLOCAMENTO);
    expect(spec("obras-linha").paint!["line-width"]).toEqual(["get", "largura"]);
    expect(spec("obras-linha-tracejada").paint!["line-offset"]).toEqual(EXPR_DESLOCAMENTO);
    expect(spec("obras-linha-tracejada").paint!["line-dasharray"]).toEqual([2, 1.5]);
    expect(JSON.stringify(spec("obras-linha-tracejada").filter)).toContain('["==",["get","tracejada"],true]');
    expect(JSON.stringify(spec("obras-linha").filter)).toContain('["!=",["get","tracejada"],true]');
  });
  it("a expressão de deslocamento é a do desenho, interpolada pelo zoom (T-282: paradas 8→3, 12→6, 16→10)", () => {
    expect(EXPR_DESLOCAMENTO).toEqual([
      "interpolate", ["linear"], ["zoom"],
      8, ["*", ["get", "lado"], 3], 12, ["*", ["get", "lado"], 6], 16, ["*", ["get", "lado"], 10],
    ]);
  });
  it("T-282: opacidade das linhas e dos marcadores vem da propriedade 'provisoria' (45 %)", () => {
    expect(OPACIDADE_PROVISORIA).toBe(0.45);
    expect(opacidadeObras(1)).toEqual(["*", 1, ["case", ["==", ["get", "provisoria"], true], 0.45, 1]]);
    expect(opacidadeObras(0.25)).toEqual(["*", 0.25, ["case", ["==", ["get", "provisoria"], true], 0.45, 1]]);
    const { m, spec } = mapa();
    adicionarCamadasObras(m as never, VAZIO, null);
    expect(spec("obras-linha").paint!["line-opacity"]).toEqual(opacidadeObras(1));
    expect(spec("obras-linha-tracejada").paint!["line-opacity"]).toEqual(opacidadeObras(1));
    expect(spec("obras-marcador").paint!["icon-opacity"]).toEqual(opacidadeObras(1));
  });
  it("T-282: a troca de vista reescreve a opacidade mantendo a expressão do acesso provisório", () => {
    const { m } = mapa();
    const setPaintProperty = vi.fn();
    adicionarCamadasObras(m as never, VAZIO, null);
    const alvo = { ...m, setPaintProperty };
    aplicarVista(alvo as never, "materiais");
    expect(setPaintProperty).toHaveBeenCalledWith("obras-linha", "line-opacity", opacidadeObras(0.25));
    expect(setPaintProperty).toHaveBeenCalledWith("obras-linha-tracejada", "line-opacity", opacidadeObras(0.25));
    expect(setPaintProperty).toHaveBeenCalledWith("obras-marcador", "icon-opacity", opacidadeObras(0.25));
    setPaintProperty.mockClear();
    aplicarVista(alvo as never, "obras");
    expect(setPaintProperty).toHaveBeenCalledWith("obras-linha", "line-opacity", opacidadeObras(1));
    expect(setPaintProperty).toHaveBeenCalledWith("obras-marcador", "icon-opacity", opacidadeObras(1));
  });
  it("os dois halos de destaque usam o mesmo deslocamento; a camada tracejada também é clicável", () => {
    const { m, spec } = mapa();
    adicionarCamadasObras(m as never, VAZIO, "x");
    expect(spec("obras-destaque-linha").paint!["line-offset"]).toEqual(EXPR_DESLOCAMENTO);
    expect(CAMADAS_OBRA_CLICAVEIS).toEqual(["obras-linha", "obras-linha-tracejada", "obras-marcador"]);
  });
});

describe("T-281 camadas dos níveis", () => {
  it("fonte e camadas: base, linha, toque (transparente e larga); rótulo só com glifos", () => {
    const sem = mapa();
    comMedia(SEM_MEDIA, () => adicionarCamadasNiveis(sem.m as never, VAZIO));
    expect(sem.m.addSource).toHaveBeenCalledWith("niveis", expect.objectContaining({ type: "geojson" }));
    expect(sem.spec("niveis-linha").paint!["line-width"]).toBe(6);
    expect(sem.spec("niveis-linha").paint!["line-color"]).toEqual(["get", "cor"]);
    expect(sem.spec("niveis-base").paint!["line-width"]).toBe(10);
    expect(sem.spec("niveis-toque").paint!["line-opacity"]).toBe(0);
    expect(sem.spec("niveis-toque").paint!["line-width"]).toBe(24);
    expect(sem.spec("niveis-rotulo")).toBeUndefined();
    const com = mapa({ glifos: true });
    comMedia(SEM_MEDIA, () => adicionarCamadasNiveis(com.m as never, VAZIO));
    expect(com.spec("niveis-rotulo").layout!["symbol-placement"]).toBe("line");
  });
  it("em ponteiro de toque a camada de acerto tem 44 px", () => {
    comMedia((q) => q === "(pointer: coarse)", () => {
      const { m, spec } = mapa();
      adicionarCamadasNiveis(m as never, VAZIO);
      expect(spec("niveis-toque").paint!["line-width"]).toBe(44);
    });
  });
  it("visibilidade por nível: obras só no nível de obra; linhas só acima dele e só na vista de obras", () => {
    const { m } = mapa({ glifos: true });
    adicionarCamadasObras(m as never, VAZIO, null);
    adicionarCamadasNiveis(m as never, VAZIO);
    const visib = () => Object.fromEntries(m.setLayoutProperty.mock.calls.map((c) => [c[0], c[2]]));
    aplicarNivel(m as never, "lote", "obras");
    expect(visib()).toMatchObject({
      "obras-linha": "none", "obras-linha-tracejada": "none", "obras-marcador": "none",
      "niveis-linha": "visible", "niveis-toque": "visible", "niveis-rotulo": "visible", "niveis-base": "none",
    });
    m.setLayoutProperty.mockClear();
    aplicarNivel(m as never, "obra", "obras");
    expect(visib()).toMatchObject({ "obras-linha": "visible", "niveis-linha": "none", "niveis-toque": "none", "niveis-base": "visible" });
    m.setLayoutProperty.mockClear();
    aplicarNivel(m as never, "th", "materiais");
    expect(visib()).toMatchObject({ "niveis-linha": "none", "niveis-toque": "none", "niveis-base": "none", "obras-linha": "none" });
  });
});

describe("T-281 câmera por nível", () => {
  it("duração de 220 ms; 0 com movimento reduzido", () => {
    comMedia(SEM_MEDIA, () => expect(duracaoCamera()).toBe(220));
    comMedia((q) => q.includes("reduce"), () => expect(duracaoCamera()).toBe(0));
  });
  it("enquadrar: sem animar fica em 0; animando usa a duração; sem caixa não faz nada", () => {
    comMedia(SEM_MEDIA, () => {
      const { m } = mapa();
      enquadrar(m as never, [[-40, -12], [-39, -11]]);
      expect(m.fitBounds).toHaveBeenLastCalledWith([[-40, -12], [-39, -11]], expect.objectContaining({ padding: { top: PADDING_TOPO_PX, bottom: PADDING_BASE_PX, left: PADDING_LATERAL_PX, right: PADDING_LATERAL_PX }, maxZoom: 13, duration: 0 }));
      // T-282: a folga de baixo é a medida do rodapé do mapa (antes: constante de 150 px)
      enquadrar(m as never, [[-40, -12], [-39, -11]], false, 239);
      expect(m.fitBounds).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ padding: { top: PADDING_TOPO_PX, bottom: 239, left: PADDING_LATERAL_PX, right: PADDING_LATERAL_PX } }));
      expect(PADDING_TOPO_PX).toBeGreaterThan(PADDING_LATERAL_PX);
      enquadrar(m as never, [[-40, -12], [-39, -11]], true);
      expect(m.fitBounds).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ duration: 220 }));
      m.fitBounds.mockClear();
      enquadrar(m as never, null, true);
      expect(m.fitBounds).not.toHaveBeenCalled();
    });
  });
  it("caixaDoNivel: lote = todas as linhas do lote; obra = TH escolhido unido às obras; esmaecidas ficam fora", () => {
    const geoLote = niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: "L1", th: null, pacote: false });
    expect(caixaDoNivel(geoLote, "th", [])).toEqual([[-40, -12], [-40, -10]]);
    const geoTh = niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: "L1", th: "t1", pacote: false });
    const comLinha = { ...OBRAS_N[0], faixas: [{ ...OBRAS_N[0].faixas[0], linha: [[-41, -12.5], [-40, -11.5]] as [number, number][] }] };
    expect(caixaDoNivel(geoTh, "obra", [comLinha])).toEqual([[-41, -12.5], [-40, -11]]);
    expect(caixaDoNivel(VAZIO, "obra", [])).toBeNull();
    // sem linhas de nível (níveis vazios), cai na caixa das obras
    expect(caixaDoNivel(VAZIO, "lote", [comLinha])).toEqual([[-41, -12.5], [-40, -11.5]]);
  });
});

describe("T-282 folgaBase (câmera mede o rodapé do mapa)", () => {
  it("rodapé + margem, dentro de [mínimo, mapa − topo − margem útil]", () => {
    expect(folgaBase(215, 600)).toBe(215 + FOLGA_EXTRA_RODAPE_PX);
    expect(FOLGA_EXTRA_RODAPE_PX).toBe(24);
  });
  it("rodapé pequeno ou zero: nunca abaixo do padding de base", () => {
    expect(folgaBase(0, 600)).toBe(PADDING_BASE_PX);
    expect(folgaBase(10, 600)).toBe(PADDING_BASE_PX);
  });
  it("rodapé enorme num mapa baixo: deixa pelo menos a margem útil para a linha", () => {
    expect(MARGEM_UTIL_MIN_PX).toBe(80);
    expect(folgaBase(500, 400)).toBe(400 - PADDING_TOPO_PX - MARGEM_UTIL_MIN_PX);
  });
  it("mapa menor que o mínimo possível: vale o mínimo (sem inverter o intervalo)", () => {
    expect(folgaBase(300, 100)).toBe(PADDING_BASE_PX);
    expect(folgaBase(0, 0)).toBe(PADDING_BASE_PX);
  });
});

describe("T-282 nível de pacote", () => {
  it("o nível 'pacote' mostra as obras e a base cinza, como o nível de obra", () => {
    const { m } = mapa({ glifos: true });
    adicionarCamadasObras(m as never, VAZIO, null);
    adicionarCamadasNiveis(m as never, VAZIO);
    const visib = () => Object.fromEntries(m.setLayoutProperty.mock.calls.map((c) => [c[0], c[2]]));
    aplicarNivel(m as never, "pacote", "obras");
    expect(visib()).toMatchObject({ "obras-linha": "visible", "obras-marcador": "visible", "niveis-linha": "none", "niveis-toque": "none", "niveis-base": "visible" });
  });
  it("caixaDoNivel no pacote une a base do trecho aos acessos", () => {
    const geoTh = niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: "L1", th: "t1", pacote: true });
    const comLinha = { ...OBRAS_N[0], faixas: [{ ...OBRAS_N[0].faixas[0], linha: [[-41, -12.5], [-40, -11.5]] as [number, number][] }] };
    expect(caixaDoNivel(geoTh, "pacote", [comLinha])).toEqual([[-41, -12.5], [-40, -11]]);
  });
});

describe("hit layer exportada", () => {
  it("nome estável usado pelo mapa", () => {
    expect(CAMADA_NIVEL_TOQUE).toBe("niveis-toque");
  });
});
