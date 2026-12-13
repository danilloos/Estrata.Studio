import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { SondagemListRow } from "@/lib/sondagem/schema";

const h = vi.hoisted(() => ({
  instances: [] as any[],
  sobreFuros: false,
}));

vi.mock("@/lib/maplibre", () => {
  class FakeMap {
    handlers: Record<string, ((p?: unknown) => void)[]> = {};
    layerHandlers: Record<string, ((p?: unknown) => void)[]> = {};
    addControl = vi.fn();
    addSource = vi.fn();
    addLayer = vi.fn();
    getSource = vi.fn(() => undefined);
    getLayer = vi.fn(() => undefined);
    setFilter = vi.fn();
    fitBounds = vi.fn();
    remove = vi.fn();
    isStyleLoaded = vi.fn(() => false);
    getCanvas = () => ({ style: {} as Record<string, string> });
    queryRenderedFeatures = vi.fn(() => (h.sobreFuros ? [{}] : []));
    constructor() {
      h.instances.push(this);
    }
    on(type: string, a: unknown, b?: unknown) {
      if (typeof a === "function") (this.handlers[type] ??= []).push(a as () => void);
      else if (typeof a === "string" && typeof b === "function") (this.layerHandlers[`${type}:${a}`] ??= []).push(b as () => void);
      return this;
    }
  }
  class Popup {
    setLngLat = vi.fn(() => this);
    setDOMContent = vi.fn(() => this);
    addTo = vi.fn(() => this);
    remove = vi.fn();
  }
  class LngLatBounds {
    extend = vi.fn();
  }
  class GeoJSONSource {}
  return { maplibregl: { Map: FakeMap, Popup, NavigationControl: class {}, LngLatBounds, GeoJSONSource } };
});
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));
vi.mock("@/lib/maptiler", () => ({ maptilerStyleUrl: () => "https://style/streets" }));
vi.mock("@/components/sondagem/CartaoFuro", () => ({
  CartaoFuro: (p: { id: string; fixado: boolean; onFechar?: () => void; rodape?: React.ReactNode; previa?: { codigo: string } }) => (
    <div data-testid="cartao" data-id={p.id} data-fixado={String(p.fixado)} data-previa={p.previa?.codigo}>
      {p.onFechar && <button onClick={p.onFechar}>Fechar</button>}
      {p.rodape}
    </div>
  ),
}));

import { SondagensMapa } from "../SondagensMapa";

const furo = (id: string, codigo: string): SondagemListRow => ({
  id, codigo, km: 56.3, tipo: "spt", status: "rascunho", executora: "X", data_fim: "2026-03-10",
  rodovia: "BR-116/BA", lado: null, prof_final_m: 12.45, cota_boca_m: null, cota_origem: null, origem_dado: "concessao",
  longitude: -41.5, latitude: -12.25,
});
const ROWS = [furo("a", "SP-01"), furo("b", "SP-02")];

function feat(id: string) {
  return { features: [{ geometry: { type: "Point", coordinates: [-41.5, -12.25] }, properties: { id } }], originalEvent: { shiftKey: false }, point: { x: 1, y: 1 } };
}
const mapa = () => h.instances[0];
const layer = (type: string) => mapa().layerHandlers[`${type}:sondagens`] ?? [];
const emitirFuro = (type: string, payload?: unknown) => act(() => layer(type).forEach((cb: any) => cb(payload)));
const emitirMapa = (type: string, payload?: unknown) => act(() => (mapa().handlers[type] ?? []).forEach((cb: any) => cb(payload)));

function montar(over: Partial<React.ComponentProps<typeof SondagensMapa>> = {}) {
  const onAlternar = vi.fn();
  const r = render(<SondagensMapa sondagens={ROWS} pontos={[]} selecionados={new Set()} onAlternar={onAlternar} {...over} />);
  return { onAlternar, ...r };
}

beforeEach(() => {
  h.instances.length = 0;
  h.sobreFuros = false;
});

describe("SondagensMapa — balão do furo", () => {
  it("sem hover nem clique não há balão", () => {
    montar();
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("hover mostra o balão (não fixado) com a prévia; sair esconde", () => {
    montar();
    emitirFuro("mouseenter", feat("a"));
    const c = screen.getByTestId("cartao");
    expect(c).toHaveAttribute("data-id", "a");
    expect(c).toHaveAttribute("data-fixado", "false");
    expect(c).toHaveAttribute("data-previa", "SP-01");
    expect(screen.getByRole("region", { name: "Furo de sondagem" })).toBeInTheDocument();
    emitirFuro("mouseleave");
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("clique fixa o balão; passar o mouse em outro furo não o troca; sair do furo não o fecha", () => {
    montar();
    emitirFuro("click", feat("a"));
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-fixado", "true");
    emitirFuro("mouseenter", feat("b"));
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-id", "a");
    emitirFuro("mouseleave");
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-id", "a");
  });

  it("D1: o mouse sai do mapa por cima do furo sem disparar o mouseleave da camada: o balão de hover some; o fixado fica", () => {
    montar();
    emitirFuro("mouseenter", feat("a"));
    expect(screen.getByTestId("cartao")).toBeInTheDocument();
    fireEvent.mouseLeave(screen.getByTestId("sondagens-mapa-wrap"));
    expect(screen.queryByTestId("cartao")).toBeNull();
    emitirFuro("click", feat("a"));
    fireEvent.mouseLeave(screen.getByTestId("sondagens-mapa-wrap"));
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-fixado", "true");
  });

  it("toque (só clique, sem hover) fixa no primeiro toque", () => {
    montar();
    emitirFuro("click", feat("b"));
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-id", "b");
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-fixado", "true");
  });

  it("clique no mapa vazio limpa; clique em cima de furo não limpa", () => {
    montar();
    emitirFuro("click", feat("a"));
    h.sobreFuros = true;
    emitirMapa("click", { point: { x: 1, y: 1 } });
    expect(screen.getByTestId("cartao")).toBeInTheDocument();
    h.sobreFuros = false;
    emitirMapa("click", { point: { x: 9, y: 9 } });
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("'Fechar' limpa o balão fixado", () => {
    montar();
    emitirFuro("click", feat("a"));
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("Escape limpa o balão fixado", () => {
    montar();
    emitirFuro("click", feat("a"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("Shift+clique seleciona para o perfil e não fixa", () => {
    const { onAlternar } = montar();
    emitirFuro("click", { ...feat("a"), originalEvent: { shiftKey: true } });
    expect(onAlternar).toHaveBeenCalledWith("a");
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("a dica do Shift+clique fica no rodapé do balão", () => {
    montar();
    emitirFuro("click", feat("a"));
    expect(screen.getByText("Shift+clique seleciona para o perfil.")).toBeInTheDocument();
  });

  it("não cria mais popup de DOM para furo", () => {
    montar();
    emitirFuro("click", feat("a"));
    expect(document.querySelector(".maplibregl-popup")).toBeNull();
  });

  it("destaque vindo da lista (foco na linha) mostra o balão", () => {
    const { rerender } = montar({ destaqueId: "b" });
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-id", "b");
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-fixado", "false");
    rerender(<SondagensMapa sondagens={ROWS} pontos={[]} selecionados={new Set()} onAlternar={vi.fn()} destaqueId={null} />);
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("furo fixado que sai do filtro some", () => {
    const { rerender } = montar();
    emitirFuro("click", feat("a"));
    rerender(<SondagensMapa sondagens={[ROWS[1]]} pontos={[]} selecionados={new Set()} onAlternar={vi.fn()} />);
    expect(screen.queryByTestId("cartao")).toBeNull();
  });
});
