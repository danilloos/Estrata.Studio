import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";
import type { PontoMaterial } from "@/lib/domain/obra/pontos";
import { niveisParaGeoJson } from "@/lib/domain/obra/hierarquia";
import { NIVEIS } from "./_fixtura_niveis";

const h = vi.hoisted(() => ({
  instances: [] as any[],
  falhar: false,
  basemaps: true,
  styleCarregado: true,
}));

vi.mock("@/lib/maplibre", () => {
  class FakeMap {
    handlers: Record<string, ((payload?: unknown) => void)[]> = {};
    layerHandlers: Record<string, ((payload?: unknown) => void)[]> = {};
    addImage = vi.fn();
    hasImage = vi.fn(() => false);
    setPaintProperty = vi.fn();
    setLayoutProperty = vi.fn();
    camadas = new Set<string>();
    setData = vi.fn();
    addSource = vi.fn();
    addLayer = vi.fn((l: { id: string }) => {
      this.camadas.add(l.id);
    });
    queryRenderedFeatures = vi.fn(() => [] as unknown[]);
    getLayer = (id: string) => (this.camadas.has(id) ? { id } : undefined);
    getStyle = () => (h.styleCarregado ? { layers: [] } : undefined);
    setFilter = vi.fn();
    fitBounds = vi.fn();
    addControl = vi.fn();
    setStyle = vi.fn();
    remove = vi.fn();
    getCanvas = () => ({ style: {} as Record<string, string> });
    constructor() {
      if (h.falhar) throw new Error("WebGL indisponivel");
      h.instances.push(this);
    }
    on(type: string, a: unknown, b?: unknown) {
      const cb = typeof a === "function" ? a : b;
      if (typeof cb === "function" && typeof a === "function") (this.handlers[type] ??= []).push(cb as () => void);
      if (typeof a === "string" && typeof cb === "function") (this.layerHandlers[`${type}:${a}`] ??= []).push(cb as () => void);
      return this;
    }
    once(type: string, cb: () => void) {
      return this.on(type, cb);
    }
    off(type: string, cb: () => void) {
      this.handlers[type] = (this.handlers[type] ?? []).filter((x) => x !== cb);
      return this;
    }
    getSource() {
      return { setData: this.setData };
    }
    emitCamada(type: string, camada: string, payload?: unknown) {
      (this.layerHandlers[`${type}:${camada}`] ?? []).forEach((cb) => cb(payload));
    }
    emit(type: string, payload?: unknown) {
      (this.handlers[type] ?? []).forEach((cb) => cb(payload));
    }
  }
  return { maplibregl: { Map: FakeMap, NavigationControl: class {} } };
});
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/components/sondagem/CartaoFuro", () => ({
  CartaoFuro: (p: { id: string; fixado: boolean; onFechar?: () => void }) => (
    <div>
      cartao-furo {p.id} fixado={String(p.fixado)}
      <button type="button" onClick={p.onFechar}>fechar-stub</button>
    </div>
  ),
}));
vi.mock("@/lib/maptiler", () => ({
  maptilerStyleUrl: (id: string) => (h.basemaps ? `https://style/${id}` : null),
}));

import EscolhaObraMapa, { type EscolhaObraMapaProps } from "../EscolhaObraMapa";
import { opacidadeObras } from "../mapa_camadas";

const obra = (over: Partial<ObraEscolha> = {}): ObraEscolha => ({
  id: "a", nome: "Obra Alfa", codigo: "OA-1", role: "gestor", situacao: "ativo",
  projeto_id: "p1", projeto_nome: "Concessão Um", ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: null, ...over,
});
const comLinha = obra({
  faixas: [{ id: "f", rodovia: "BR-116", km_inicial: 1, km_final: 2, sentido: null, linha: [[-46, -23], [-45, -22]] }],
});

function props(over: Partial<EscolhaObraMapaProps> = {}): EscolhaObraMapaProps {
  return {
    obras: [], contagem: { ativo: 3, pausado: 2, encerrado: 1 },
    situacoesAtivas: ["ativo", "pausado"], onAlternarSituacao: vi.fn(),
    destacada: null, onDestacar: vi.fn(), onEntrar: vi.fn(), entrando: null, ...over,
  };
}
const carregar = () => act(() => h.instances[0].emit("load"));

beforeEach(() => {
  h.instances.length = 0;
  h.falhar = false;
  h.basemaps = true;
  h.styleCarregado = true;
});

describe("EscolhaObraMapa", () => {
  it("legenda mostra contagem e aria-pressed; clique alterna", () => {
    const p = props();
    render(<EscolhaObraMapa {...p} />);
    expect(screen.getByRole("group", { name: /Legenda: situação da obra/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ativa \(3\)/ })).toHaveAttribute("aria-pressed", "true");
    const enc = screen.getByRole("button", { name: /Encerrada \(1\)/ });
    expect(enc).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(enc);
    expect(p.onAlternarSituacao).toHaveBeenCalledWith("encerrado");
  });

  it("sem geometria não chama fitBounds", async () => {
    render(<EscolhaObraMapa {...props({ obras: [obra()] })} />);
    await carregar();
    expect(h.instances[0].fitBounds).not.toHaveBeenCalled();
  });

  it("obra com linha: setData recebe LineString e fitBounds roda 1 vez (obras antes do load)", async () => {
    const { rerender } = render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
    await carregar();
    const m = h.instances[0];
    const fc = m.setData.mock.calls.at(-1)[0];
    expect(fc.features.map((f: GeoJSON.Feature) => f.geometry.type)).toEqual(["LineString", "Point"]);
    expect(m.fitBounds).toHaveBeenCalledTimes(1);
    rerender(<EscolhaObraMapa {...props({ obras: [comLinha], destacada: "a" })} />);
    expect(m.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("obras chegando depois do load também são aplicadas", async () => {
    const { rerender } = render(<EscolhaObraMapa {...props()} />);
    await carregar();
    rerender(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
    const m = h.instances[0];
    expect(m.setData.mock.calls.at(-1)[0].features).toHaveLength(2);
    expect(m.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("destacada mostra o cartão e Entrar chama onEntrar", () => {
    const p = props({ obras: [obra()], destacada: "a" });
    render(<EscolhaObraMapa {...p} />);
    const card = screen.getByRole("region", { name: "Obra selecionada" });
    expect(card).toHaveTextContent("Obra Alfa");
    expect(card).toHaveTextContent("sem localização");
    fireEvent.click(screen.getByRole("button", { name: "Entrar nesta obra" }));
    expect(p.onEntrar).toHaveBeenCalledWith("a");
  });

  it("destacada fora das obras filtradas não mostra cartão", () => {
    render(<EscolhaObraMapa {...props({ obras: [], destacada: "a" })} />);
    expect(screen.queryByRole("region", { name: "Obra selecionada" })).not.toBeInTheDocument();
  });

  it("construtor do Map lançando mostra aviso e mantém a legenda", () => {
    h.falhar = true;
    render(<EscolhaObraMapa {...props()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Mapa indisponível");
    expect(screen.getByRole("button", { name: /Ativa \(3\)/ })).toBeInTheDocument();
  });

  it("erro de tile/sprite antes do load NÃO mostra Mapa indisponível", () => {
    render(<EscolhaObraMapa {...props()} />);
    const m = h.instances[0];
    act(() => m.emit("error", { sourceId: "openmaptiles", tile: {}, error: new Error("404") }));
    act(() => m.emit("error", { error: new Error("sprite 404") }));
    expect(screen.queryByText(/Mapa indisponível/)).not.toBeInTheDocument();
  });

  it("estilo que não carrega (sem getStyle) antes do load mostra Mapa indisponível", () => {
    h.styleCarregado = false;
    render(<EscolhaObraMapa {...props()} />);
    act(() => h.instances[0].emit("error", { error: new Error("style 401") }));
    expect(screen.getByRole("status")).toHaveTextContent("Mapa indisponível");
  });

  it("clique antes do load não lança nem marca falha", () => {
    render(<EscolhaObraMapa {...props({ obras: [obra()] })} />);
    const m = h.instances[0];
    expect(() => act(() => m.emit("click", { point: { x: 1, y: 1 } }))).not.toThrow();
    expect(m.queryRenderedFeatures).not.toHaveBeenCalled();
    expect(screen.queryByText(/Mapa indisponível/)).not.toBeInTheDocument();
  });

  it("clicar no basemap já ativo não chama setStyle", async () => {
    render(<EscolhaObraMapa {...props()} />);
    await carregar();
    fireEvent.click(screen.getByRole("button", { name: "Ruas" }));
    expect(h.instances[0].setStyle).not.toHaveBeenCalled();
  });

  it("trocar basemap usa setStyle sem diff e reaplica fonte/camadas e dados no style.load", async () => {
    const { rerender } = render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
    await carregar();
    const m = h.instances[0];
    m.addSource.mockClear();
    m.addLayer.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Satélite" }));
    expect(m.setStyle).toHaveBeenCalledWith("https://style/hybrid", { diff: false });
    act(() => m.emit("style.load"));
    expect(m.addSource).toHaveBeenCalledTimes(1);
    expect(m.addSource.mock.calls[0][1].data.features).toHaveLength(2);
    expect(m.addLayer).toHaveBeenCalledTimes(5); // T-281: + camada tracejada
    m.setData.mockClear();
    rerender(<EscolhaObraMapa {...props({ obras: [comLinha, obra({ id: "b" })], destacada: "a" })} />);
    expect(m.setData).toHaveBeenCalled();
  });

  it("trocar basemap duas vezes antes do style.load monta as camadas uma vez só", async () => {
    render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
    await carregar();
    const m = h.instances[0];
    m.addSource.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Satélite" }));
    fireEvent.click(screen.getByRole("button", { name: "Ruas" }));
    act(() => m.emit("style.load"));
    expect(m.addSource.mock.calls.filter((c: [string]) => c[0] === "obras")).toHaveLength(1);
  });

  it("botões de basemap dizem qual está ativo (aria-pressed)", async () => {
    render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
    await carregar();
    expect(screen.getByRole("button", { name: "Ruas" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Satélite" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("group", { name: "Mapa de fundo" })).toBeInTheDocument();
  });

  it("camadas de obra: linha + marcador de ícone (symbol), sem círculo antigo (T-212)", async () => {
    render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
    await carregar();
    const m = h.instances[0];
    const ids = m.addLayer.mock.calls.map((c: [{ id: string }]) => c[0].id);
    expect(ids).toEqual(expect.arrayContaining(["obras-linha", "obras-marcador"]));
    expect(ids).not.toContain("obras-ponto");
    const marcador = m.addLayer.mock.calls.find((c: [{ id: string }]) => c[0].id === "obras-marcador")[0];
    expect(marcador.type).toBe("symbol");
    for (const camada of ["obras-linha", "obras-marcador"]) {
      expect(m.layerHandlers[`mousemove:${camada}`]?.length, camada).toBe(1);
      expect(m.layerHandlers[`mouseleave:${camada}`]?.length, camada).toBe(1);
    }
  });

  it("trocar basemap recria o marcador depois do style.load (ícones somem sem isso)", async () => {
    render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
    await carregar();
    const m = h.instances[0];
    m.addLayer.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Satélite" }));
    act(() => m.emit("style.load"));
    expect(m.addLayer.mock.calls.map((c: [{ id: string }]) => c[0].id)).toContain("obras-marcador");
  });

  it("legenda de tipos aparece quando há tipos e repassa o clique", () => {
    const onAlternarTipo = vi.fn();
    render(<EscolhaObraMapa {...props({
      tipos: [{ token: "oae", rotulo: "OAE", n: 2, icone: "oae" }], tiposAtivos: [], onAlternarTipo,
    })} />);
    fireEvent.click(screen.getByRole("button", { name: /OAE \(2\)/ }));
    expect(onAlternarTipo).toHaveBeenCalledWith("oae");
  });

  describe("vista de materiais (T-212)", () => {
    const ponto = (over: Partial<PontoMaterial> & { id: string }): PontoMaterial => ({
      camada: "furos", titulo: "SP-01", codigo: "SP-01", detalhe: null, rodovia: null, km: null, coord: [-39, -9],
      projeto_id: "p1", obra_id: null, furo_tipo: null, furo_status: null, furo_origem: null,
      jazida_status: null, jazida_conf: null, ...over,
    });
    const pontos = [ponto({ id: "s1" }), ponto({ id: "u1", camada: "usinas", titulo: "Usina X", obra_id: "o9" })];
    const extra = (over: Partial<EscolhaObraMapaProps> = {}) => props({
      obras: [comLinha], vista: "materiais", onMudarVista: vi.fn(), pontos,
      contagemCamadas: { furos: 1, jazidas: 0, pedreiras: 0, usinas: 1 },
      camadasAtivas: ["furos", "jazidas", "pedreiras", "usinas"], onAlternarCamada: vi.fn(),
      estadoPontos: "pronto", obraAtiva: null, onAbrirPonto: vi.fn(), ...over,
    });
    const clicarPonto = (m: any, pontoId: string) => {
      m.queryRenderedFeatures.mockImplementation((_p: unknown, o: { layers: string[] }) =>
        o.layers.includes("pontos-marcador") ? [{ properties: { pontoId } }] : []);
      act(() => m.emit("click", { point: { x: 1, y: 1 } }));
    };

    it("camada de pontos no load, obras esmaecidas; voltar a obras restaura sem refazer o enquadramento", async () => {
      const { rerender } = render(<EscolhaObraMapa {...extra()} />);
      await carregar();
      const m = h.instances[0];
      expect(m.addLayer.mock.calls.map((c: [{ id: string }]) => c[0].id)).toContain("pontos-marcador");
      // T-282: a opacidade é uma expressão (acesso provisório fica a 45 % em qualquer vista)
      expect(m.setPaintProperty).toHaveBeenCalledWith("obras-linha", "line-opacity", opacidadeObras(0.25));
      const enquadramentos = m.fitBounds.mock.calls.length;
      rerender(<EscolhaObraMapa {...extra({ vista: "obras" })} />);
      expect(m.setPaintProperty).toHaveBeenCalledWith("obras-linha", "line-opacity", opacidadeObras(1));
      expect(m.fitBounds.mock.calls.length).toBe(enquadramentos);
    });

    it("D1: sair do mapa limpa o hover do furo e da obra; o furo fixado fica", async () => {
      const p = extra();
      render(<EscolhaObraMapa {...p} />);
      await carregar();
      const m = h.instances[0];
      act(() => m.emitCamada("mousemove", "pontos-marcador", { features: [{ properties: { pontoId: "s1" } }] }));
      expect(screen.getByRole("region", { name: "Furo de sondagem" })).toHaveTextContent("fixado=false");
      fireEvent.mouseLeave(screen.getByTestId("escolha-obra-mapa"));
      expect(screen.queryByRole("region", { name: "Furo de sondagem" })).not.toBeInTheDocument();
      expect(p.onDestacar).toHaveBeenLastCalledWith(null);
      clicarPonto(m, "s1");
      fireEvent.mouseLeave(screen.getByTestId("escolha-obra-mapa"));
      expect(screen.getByRole("region", { name: "Furo de sondagem" })).toHaveTextContent("fixado=true");
    });

    it("T-281: fixar um furo mostra o cartão compartilhado, sem 'Ver obras' nem a frase de escolher obra", async () => {
      render(<EscolhaObraMapa {...extra()} />);
      await carregar();
      clicarPonto(h.instances[0], "s1");
      const balao = screen.getByRole("region", { name: "Furo de sondagem" });
      expect(balao).toHaveTextContent("cartao-furo s1 fixado=true");
      expect(screen.queryByText("Escolha uma obra para abrir este registro.")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Ver obras" })).not.toBeInTheDocument();
    });

    it("T-281: 'Fechar' do cartão do furo e clique no mapa vazio limpam; jazida sem obra ainda pede escolher", async () => {
      render(<EscolhaObraMapa {...extra({ pontos: [...pontos, ponto({ id: "j1", camada: "jazidas", titulo: "Jazida A" })] })} />);
      await carregar();
      const m = h.instances[0];
      clicarPonto(m, "s1");
      fireEvent.click(screen.getByRole("button", { name: "fechar-stub" }));
      expect(screen.queryByRole("region", { name: "Furo de sondagem" })).not.toBeInTheDocument();
      clicarPonto(m, "j1");
      expect(screen.getByRole("region", { name: "Ponto selecionado" })).toHaveTextContent("Escolha uma obra para abrir este registro.");
      m.queryRenderedFeatures.mockImplementation(() => []);
      act(() => m.emit("click", { point: { x: 1, y: 1 } }));
      expect(screen.queryByRole("region", { name: "Ponto selecionado" })).not.toBeInTheDocument();
    });

    it("usina: Entrar na obra e abrir chama onAbrirPonto", async () => {
      const p = extra();
      render(<EscolhaObraMapa {...p} />);
      await carregar();
      clicarPonto(h.instances[0], "u1");
      fireEvent.click(screen.getByRole("button", { name: "Entrar na obra e abrir" }));
      expect(p.onAbrirPonto).toHaveBeenCalledWith({ tipo: "entrar", obraId: "o9", href: "/usinas/u1" });
    });

    it("sem onMudarVista não há controle de vista; em materiais a legenda de situação some", () => {
      const { unmount } = render(<EscolhaObraMapa {...props()} />);
      expect(screen.queryByRole("radiogroup", { name: "Vista do mapa" })).not.toBeInTheDocument();
      unmount();
      render(<EscolhaObraMapa {...extra()} />);
      expect(screen.queryByRole("group", { name: /Legenda: situação da obra/ })).not.toBeInTheDocument();
    });
  });

  describe("níveis (T-281)", () => {
    const geo = niveisParaGeoJson(NIVEIS, { concessao: null, lote: null, th: null, pacote: false });
    const caixa: [[number, number], [number, number]] = [[-40, -12], [-39, -9]];
    const nivelProps = (over: Partial<EscolhaObraMapaProps> = {}) => props({
      obras: [comLinha], nivel: "lote", niveisGeo: geo, caixaNivel: caixa, dicasNivel: { "p1|L1": "Zona Z01 · 2 trechos · 3 obras" },
      onEntrarNivel: vi.fn(), ...over,
    });
    const acertar = (m: any, props: Record<string, unknown>) => {
      m.queryRenderedFeatures.mockImplementation((_p: unknown, o: { layers: string[] }) =>
        o.layers.includes("niveis-toque") ? [{ properties: props }] : []);
    };

    it("cria a fonte e as camadas dos níveis e aplica a visibilidade do nível", async () => {
      render(<EscolhaObraMapa {...nivelProps()} />);
      await carregar();
      const m = h.instances[0];
      const ids = m.addLayer.mock.calls.map((c: [{ id: string }]) => c[0].id);
      expect(ids).toEqual(expect.arrayContaining(["niveis-linha", "niveis-toque", "niveis-base"]));
      expect(m.setLayoutProperty).toHaveBeenCalledWith("obras-linha", "visibility", "none");
      expect(m.setLayoutProperty).toHaveBeenCalledWith("niveis-toque", "visibility", "visible");
    });

    it("clicar numa linha de nível desce um nível com os ids da linha", async () => {
      const p = nivelProps();
      render(<EscolhaObraMapa {...p} />);
      await carregar();
      const m = h.instances[0];
      acertar(m, { thId: "t1", loteChave: "L1", projetoId: "p1" });
      act(() => m.emit("click", { point: { x: 5, y: 5 } }));
      expect(p.onEntrarNivel).toHaveBeenCalledWith({ projetoId: "p1", loteChave: "L1", thId: "t1" });
    });

    it("sem linha de nível sob o clique, nada desce; no nível de obra o clique é o de sempre", async () => {
      const p = nivelProps();
      render(<EscolhaObraMapa {...p} />);
      await carregar();
      act(() => h.instances[0].emit("click", { point: { x: 5, y: 5 } }));
      expect(p.onEntrarNivel).not.toHaveBeenCalled();
      const q = nivelProps({ nivel: "obra" });
      const { unmount } = render(<EscolhaObraMapa {...q} />);
      await act(() => h.instances[1].emit("load"));
      const m = h.instances[1];
      acertar(m, { thId: "t1", loteChave: "L1", projetoId: "p1" });
      act(() => m.emit("click", { point: { x: 5, y: 5 } }));
      expect(q.onEntrarNivel).not.toHaveBeenCalled();
      unmount();
    });

    it("passar o mouse mostra a dica do grupo; sair some", async () => {
      render(<EscolhaObraMapa {...nivelProps()} />);
      await carregar();
      const m = h.instances[0];
      expect(m.layerHandlers["mousemove:niveis-toque"]).toHaveLength(1);
      act(() => m.emitCamada("mousemove", "niveis-toque", { point: { x: 10, y: 20 }, features: [{ properties: { thId: "t1", loteChave: "L1", projetoId: "p1" } }] }));
      expect(screen.getByRole("tooltip")).toHaveTextContent("Zona Z01 · 2 trechos · 3 obras");
      act(() => m.emitCamada("mouseleave", "niveis-toque"));
      expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    });

    it("no nível de TH a dica vem do id do TH", async () => {
      render(<EscolhaObraMapa {...nivelProps({ nivel: "th", dicasNivel: { t1: "TH01 · 2 obras" } })} />);
      await carregar();
      const m = h.instances[0];
      act(() => m.emitCamada("mousemove", "niveis-toque", { point: { x: 1, y: 1 }, features: [{ properties: { thId: "t1", loteChave: "L1", projetoId: "p1" } }] }));
      expect(screen.getByRole("tooltip")).toHaveTextContent("TH01 · 2 obras");
    });

    it("fitBounds por nível: 1ª vez sem animação, troca de nível anima; mesma caixa não repete", async () => {
      const { rerender } = render(<EscolhaObraMapa {...nivelProps()} />);
      await carregar();
      const m = h.instances[0];
      expect(m.fitBounds).toHaveBeenCalledTimes(1);
      expect(m.fitBounds.mock.calls[0][0]).toEqual(caixa);
      expect(m.fitBounds.mock.calls[0][1]).toMatchObject({ duration: 0 });
      rerender(<EscolhaObraMapa {...nivelProps()} />);
      expect(m.fitBounds).toHaveBeenCalledTimes(1);
      const outra: [[number, number], [number, number]] = [[-40, -12], [-40, -11]];
      rerender(<EscolhaObraMapa {...nivelProps({ nivel: "th", caixaNivel: outra })} />);
      expect(m.fitBounds).toHaveBeenCalledTimes(2);
      expect(m.fitBounds.mock.calls[1][0]).toEqual(outra);
      expect(m.fitBounds.mock.calls[1][1].duration).toBeGreaterThanOrEqual(0);
      expect(m.setLayoutProperty).toHaveBeenCalledWith("niveis-linha", "visibility", "visible");
    });

    it("mudar os dados dos níveis reenvia a fonte", async () => {
      const { rerender } = render(<EscolhaObraMapa {...nivelProps()} />);
      await carregar();
      const m = h.instances[0];
      m.setData.mockClear();
      const outroGeo = niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: "L1", th: null, pacote: false });
      rerender(<EscolhaObraMapa {...nivelProps({ niveisGeo: outroGeo })} />);
      expect(m.setData.mock.calls.some((c: [GeoJSON.FeatureCollection]) => c[0] === outroGeo)).toBe(true);
    });

    it("legenda mostra o grupo Traçado só no nível de obra", async () => {
      const dup = obra({ id: "d", tipo_chave: "duplicacao", faixas: comLinha.faixas });
      const { unmount } = render(<EscolhaObraMapa {...nivelProps({ obras: [dup], nivel: "lote" })} />);
      expect(screen.queryByRole("group", { name: "Legenda: traçado" })).not.toBeInTheDocument();
      unmount();
      render(<EscolhaObraMapa {...nivelProps({ obras: [dup], nivel: "obra" })} />);
      expect(screen.getByRole("group", { name: "Legenda: traçado" })).toHaveTextContent("Duplicação sem lado informado: pistas centradas no eixo");
    });
  });

  describe("T-282: pacote de acessos, localização provisória e defeitos do celular", () => {
    const acesso = (id: string, loc: ObraEscolha["localizacao"]) => obra({
      id, nome: `Acesso ${id}`, tipo_chave: "acessos", localizacao: loc, th_id: "t1", principal_id: null,
      faixas: [{ id: `f${id}`, rodovia: "BR-116", km_inicial: 1, km_final: 2, sentido: null, linha: [[-46, -23], [-45, -22]] }],
    });

    it("no nível de pacote as linhas das obras ficam visíveis e a base do trecho cinza aparece", async () => {
      render(<EscolhaObraMapa {...props({
        obras: [acesso("a1", "provisoria")], nivel: "pacote", niveisGeo: niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: "L1", th: "t1", pacote: true }),
      })} />);
      await carregar();
      const m = h.instances[0];
      expect(m.setLayoutProperty).toHaveBeenCalledWith("obras-linha", "visibility", "visible");
      expect(m.setLayoutProperty).toHaveBeenCalledWith("niveis-base", "visibility", "visible");
      expect(m.setLayoutProperty).toHaveBeenCalledWith("niveis-toque", "visibility", "none");
    });

    it("clicar na linha de um acesso do pacote abre o cartão com 'Entrar nesta obra' e a etiqueta de localização provisória", async () => {
      const p = props({
        obras: [acesso("a1", "provisoria")], nivel: "pacote", niveisGeo: niveisParaGeoJson(NIVEIS, { concessao: "p1", lote: "L1", th: "t1", pacote: true }),
        onEntrarNivel: vi.fn(),
      });
      render(<EscolhaObraMapa {...p} />);
      await carregar();
      const m = h.instances[0];
      m.queryRenderedFeatures.mockImplementation((_p: unknown, o: { layers: string[] }) =>
        o.layers.includes("obras-linha") ? [{ properties: { obraId: "a1" } }] : []);
      act(() => m.emit("click", { point: { x: 1, y: 1 } }));
      const card = screen.getByRole("region", { name: "Obra selecionada" });
      expect(card).toHaveTextContent("Acesso a1");
      expect(card).toHaveTextContent("Localização provisória");
      fireEvent.click(screen.getByRole("button", { name: "Entrar nesta obra" }));
      expect(p.onEntrar).toHaveBeenCalledWith("a1");
      expect(p.onEntrarNivel).not.toHaveBeenCalled();
    });

    it("cartão de acesso confirmado não leva a etiqueta", () => {
      render(<EscolhaObraMapa {...props({ obras: [acesso("a2", "confirmada")], destacada: "a2" })} />);
      expect(screen.getByRole("region", { name: "Obra selecionada" })).not.toHaveTextContent("Localização provisória");
    });

    it("o GeoJSON leva 'provisoria' nas linhas e no marcador do acesso", async () => {
      render(<EscolhaObraMapa {...props({ obras: [acesso("a1", "provisoria"), acesso("a2", "confirmada")] })} />);
      await carregar();
      const fc = h.instances[0].setData.mock.calls.at(-1)[0] as GeoJSON.FeatureCollection;
      expect(fc.features.filter((f) => f.properties?.provisoria === true).map((f) => f.properties?.obraId)).toEqual(["a1", "a1"]);
      expect(fc.features.filter((f) => f.properties?.provisoria === false)).toHaveLength(2);
    });

    it("legenda do traçado ganha a entrada de localização provisória só quando há um acesso provisório na tela", () => {
      const { unmount } = render(<EscolhaObraMapa {...props({ obras: [acesso("a2", "confirmada")], nivel: "obra" })} />);
      expect(screen.queryByText("Acesso com localização provisória: linha mais clara", { exact: false })).not.toBeInTheDocument();
      unmount();
      render(<EscolhaObraMapa {...props({ obras: [acesso("a1", "provisoria")], nivel: "obra" })} />);
      expect(screen.getByRole("group", { name: "Legenda: traçado", hidden: true })).toHaveTextContent("Acesso com localização provisória: linha mais clara");
    });

    it("no celular a legenda abre recolhida (<details> 'Tipos e traçado'); em tela larga fica aberta", () => {
      // A suíte responde matchMedia com `matches: true`: tela larga, legenda aberta.
      const { unmount } = render(<EscolhaObraMapa {...props({ obras: [acesso("a1", "provisoria")] })} />);
      expect(screen.queryByText("Tipos e traçado")).not.toBeInTheDocument();
      unmount();
      const original = window.matchMedia;
      window.matchMedia = ((q: string) => ({ matches: !q.includes("min-width"), addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
      try {
        render(<EscolhaObraMapa {...props({ obras: [acesso("a1", "provisoria")], tipos: [{ token: "acessos", rotulo: "Acessos", n: 1, icone: "acessos" }] })} />);
        expect((screen.getByText("Tipos e traçado").closest("details") as HTMLDetailsElement).open).toBe(false);
      } finally {
        window.matchMedia = original;
      }
    });

    it("a câmera usa a altura medida do rodapé do mapa como folga de baixo (legenda não cobre a linha)", async () => {
      const off = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(215);
      const alto = vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
      try {
        render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
        await carregar();
        expect(h.instances[0].fitBounds.mock.calls[0][1].padding.bottom).toBe(239);
      } finally {
        off.mockRestore();
        alto.mockRestore();
      }
    });

    it("sem medida (jsdom) a folga de baixo é o padding de base", async () => {
      render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
      await carregar();
      expect(h.instances[0].fitBounds.mock.calls[0][1].padding.bottom).toBe(60);
    });

    it("pílula Ruas/Satélite e legenda ficam separadas por gap-2 (a área de toque da pílula não cobre a legenda)", () => {
      render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
      const pilha = screen.getByRole("group", { name: "Mapa de fundo" }).parentElement as HTMLElement;
      expect(pilha.className).toContain("gap-2");
      expect(pilha.className).not.toMatch(/\bgap-1\b/);
    });
  });

  it("mapa de fundo fica no rodapé, acima da legenda, na mesma pilha (a legenda não o cobre)", async () => {
    render(<EscolhaObraMapa {...props({ obras: [comLinha] })} />);
    await carregar();
    const grupo = screen.getByRole("group", { name: "Mapa de fundo" });
    const legenda = screen.getByRole("group", { name: /Legenda: situação da obra/ });
    const pilha = grupo.parentElement as HTMLElement;
    expect(pilha).toContainElement(legenda);
    expect(pilha.className).toMatch(/bottom-3/);
    expect(pilha.className).not.toMatch(/top-/);
    expect(grupo.compareDocumentPosition(legenda) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(grupo.className).not.toMatch(/absolute/);
  });
});
