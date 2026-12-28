import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";

/**
 * Smoke do engine WebGL das camadas de ENTIDADE (T-154) e ANALÍTICAS
 * (T-155..T-157). O maplibre é mockado (jsdom não tem WebGL): aqui se valida
 * a UI em volta do canvas — toggles de camada com contagem/agregação, filtro
 * temporal global, seletor de basemap e fallback sem key. A regressão de
 * posicionamento do container é coberta pelo transversal
 * `mapa_container_position.test.ts`.
 */

// T-49: o filtro temporal virou server state (URL). O push precisa ser
// estável entre renders para os testes asseverarem a navegação.
const routerPush = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: routerPush }),
}));

/** Janela larga o bastante para conter todos os fixtures abaixo. */
const JANELA_AMPLA = { inicio: "2026-01-01", fim: "2026-12-31", truncada: false };

// Guarda os handlers registrados pelo componente para os testes dispararem eventos do mapa.
const mapa = vi.hoisted(() => ({
  instances: [] as any[],
  sobrePontos: false,
}));

vi.mock("maplibre-gl", () => {
  class Map {
    handlers: Record<string, ((p?: unknown) => void)[]> = {};
    layerHandlers: Record<string, ((p?: unknown) => void)[]> = {};
    constructor() {
      mapa.instances.push(this);
    }
    queryRenderedFeatures = vi.fn(() => (mapa.sobrePontos ? [{}] : []));
    addControl = vi.fn();
    on = vi.fn((type: string, a: unknown, b?: unknown) => {
      if (typeof a === "function") (this.handlers[type] ??= []).push(a as () => void);
      else if (typeof a === "string" && typeof b === "function") (this.layerHandlers[`${type}:${a}`] ??= []).push(b as () => void);
    });
    remove = vi.fn();
    setStyle = vi.fn();
    getSource = vi.fn(() => null);
    addSource = vi.fn();
    getLayer = vi.fn(() => ({}));
    addLayer = vi.fn();
    setLayoutProperty = vi.fn();
    isStyleLoaded = vi.fn(() => false);
    getCanvas = vi.fn(() => ({ style: {} }));
  }
  class Popup {
    remove = vi.fn();
    setLngLat = vi.fn(() => this);
    setDOMContent = vi.fn(() => this);
    addTo = vi.fn(() => this);
  }
  // maplibre-gl 6 é ESM-only e o app usa `import * as maplibregl`: as
  // classes precisam existir como export nomeado, não só em `default`.
  const mod = { Map, Popup, NavigationControl: class {}, GeoJSONSource: class {} };
  return { default: mod, ...mod };
});

vi.mock("@/components/sondagem/CartaoFuro", () => ({
  CartaoFuro: (p: { id: string; fixado: boolean; onFechar?: () => void; previa?: { codigo: string } }) => (
    <div data-testid="cartao" data-id={p.id} data-fixado={String(p.fixado)} data-previa={p.previa?.codigo}>
      {p.onFechar && <button onClick={p.onFechar}>Fechar</button>}
    </div>
  ),
}));

import { MapaCamadas } from "../MapaCamadas";
import {
  CAMADAS_ANALITICAS_META,
  CAMADAS_ENTIDADE_META,
  type CamadaEntidadeId,
  type CamadasAnaliticasData,
  type CamadasEntidadeData,
  type PontoAplicacao,
  type PontoNfe,
  type PontoProducaoEtapa,
  type PontoProducaoUsina,
} from "@/lib/mapas/camadas_analiticas/types";

const CAMADAS_VAZIAS: CamadasEntidadeData = {
  obras: [],
  trechos_ativos: [],
  trechos_inativos: [],
  jazidas: [],
  usinas: [],
  pilhas_rap: [],
  laboratorios: [],
  sondagens: [],
};

function ponto(id: string, camada: CamadaEntidadeId) {
  return { id, camada, label: `Ponto ${id}`, detalhe: null, latitude: -23.5, longitude: -46.6, href: null };
}

const CAMADAS_COM_DADOS: CamadasEntidadeData = {
  ...CAMADAS_VAZIAS,
  obras: [ponto("obra-1", "obras"), ponto("obra-2", "obras")],
  jazidas: [ponto("jaz-1", "jazidas")],
};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("MapaCamadas", () => {
  it("sem NEXT_PUBLIC_MAPTILER_KEY, mostra fallback", () => {
    render(<MapaCamadas camadas={CAMADAS_VAZIAS} />);

    expect(screen.getByTestId("mapas-entidade-fallback")).toBeInTheDocument();
    expect(screen.getByText(/Mapa indisponível/)).toBeInTheDocument();
  });

  it("com key, renderiza os 8 toggles de camada com contagem; só Sondagens nasce desligada", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    render(<MapaCamadas camadas={CAMADAS_COM_DADOS} />);

    for (const meta of CAMADAS_ENTIDADE_META) {
      const toggle = screen.getByTestId(`mapas-entidade-toggle-${meta.id}`);
      // Sondagens: acervo denso, desligado por padrão (T-193).
      expect(toggle).toHaveAttribute("data-ativo", meta.id === "sondagens" ? "false" : "true");
    }
    expect(CAMADAS_ENTIDADE_META).toHaveLength(8);
    expect(screen.getByTestId("mapas-entidade-toggle-obras").textContent).toMatch(
      /Obras \(2\)/
    );
    expect(screen.getByTestId("mapas-entidade-toggle-jazidas").textContent).toMatch(
      /Jazidas \(1\)/
    );
    expect(screen.getByTestId("mapas-entidade-map")).toBeInTheDocument();
  });

  it("toggle desliga a camada (data-ativo false) sem tocar nas outras", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    render(<MapaCamadas camadas={CAMADAS_COM_DADOS} />);

    fireEvent.click(screen.getByTestId("mapas-entidade-toggle-obras"));

    expect(screen.getByTestId("mapas-entidade-toggle-obras")).toHaveAttribute(
      "data-ativo",
      "false"
    );
    expect(screen.getByTestId("mapas-entidade-toggle-jazidas")).toHaveAttribute(
      "data-ativo",
      "true"
    );
  });

  it("seletor de basemap alterna ruas/satélite", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    render(<MapaCamadas camadas={CAMADAS_COM_DADOS} />);

    const ruas = screen.getByTestId("mapas-entidade-basemap-ruas");
    const satelite = screen.getByTestId("mapas-entidade-basemap-satelite");
    expect(ruas).toHaveAttribute("data-ativo", "true");

    fireEvent.click(satelite);

    expect(satelite).toHaveAttribute("data-ativo", "true");
    expect(ruas).toHaveAttribute("data-ativo", "false");
  });
});

const ANALITICAS_VAZIAS: CamadasAnaliticasData = {
  producao_usinas: [],
  ncs_tratamento: [],
  ncs_encerradas: [],
  ncs_canceladas: [],
  rap_patios: [],
  aplicacao_massa: [],
  nfe_usinas: [],
  producao_empreiteira: [],
  ensaios_laboratorio: [],
};

const LOTE_1: PontoProducaoUsina = {
  id: "lote-1",
  usinaId: "us-1",
  usinaNome: "Usina Alpha",
  latitude: -23.5,
  longitude: -46.6,
  quantidadeT: 100,
  dataUsinagem: "2026-09-01",
};
const LOTE_2: PontoProducaoUsina = {
  id: "lote-2",
  usinaId: "us-2",
  usinaNome: "Usina Beta",
  latitude: -23.6,
  longitude: -46.7,
  quantidadeT: 50,
  dataUsinagem: "2026-01-01",
};

describe("MapaCamadas — camadas analíticas (T-155..T-157)", () => {
  it("defaults: produção de usinas ON (status quo), as outras OFF com contagem zero", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    render(<MapaCamadas camadas={CAMADAS_VAZIAS} />);

    const producao = screen.getByTestId("mapas-analitica-toggle-producao_usinas");
    expect(producao).toHaveAttribute("data-ativo", "true");
    expect(producao.textContent).toMatch(/Produção de usinas \(0\)/);
    for (const meta of CAMADAS_ANALITICAS_META) {
      if (meta.id === "producao_usinas") continue;
      expect(screen.getByTestId(`mapas-analitica-toggle-${meta.id}`)).toHaveAttribute(
        "data-ativo",
        "false"
      );
    }
    expect(screen.getByTestId("mapas-analitica-toggle-producao_empreiteira").textContent).toMatch(
      /Produção por empreiteira \(0 etapas\)/
    );
  });

  it("agrega por usina dentro da janela recebida do servidor", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    render(
      <MapaCamadas
        camadas={CAMADAS_VAZIAS}
        analiticas={{ ...ANALITICAS_VAZIAS, producao_usinas: [LOTE_1, LOTE_2] }}
        janela={JANELA_AMPLA}
      />
    );

    expect(screen.getByTestId("mapas-analitica-toggle-producao_usinas").textContent).toMatch(
      /Produção de usinas \(2\)/
    );
  });

  it("janela estreita reaplica no client: LOTE_2 (janeiro) fica de fora", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    // O servidor já recorta, mas o client reaplica sobre o mesmo range — é o
    // que garante que a tela nunca mostre evento fora da janela pedida.
    render(
      <MapaCamadas
        camadas={CAMADAS_VAZIAS}
        analiticas={{ ...ANALITICAS_VAZIAS, producao_usinas: [LOTE_1, LOTE_2] }}
        janela={{ inicio: "2026-06-01", fim: "2026-12-31", truncada: false }}
      />
    );

    expect(screen.getByTestId("mapas-analitica-toggle-producao_usinas").textContent).toMatch(
      /Produção de usinas \(1\)/
    );
  });

  it("T-49: mudar o filtro navega com o range na URL (não filtra só no client)", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");
    routerPush.mockClear();

    render(
      <MapaCamadas
        camadas={CAMADAS_VAZIAS}
        analiticas={{ ...ANALITICAS_VAZIAS, producao_usinas: [LOTE_1, LOTE_2] }}
        janela={JANELA_AMPLA}
      />
    );

    fireEvent.change(screen.getByTestId("mapas-filtro-temporal-inicio"), {
      target: { value: "2026-06-01" },
    });

    // É a navegação que faz o SERVIDOR recortar a query — sem ela, voltaríamos
    // a buscar o histórico inteiro e a esconder no navegador.
    expect(routerPush).toHaveBeenCalledWith("/mapas?de=2026-06-01&ate=2026-12-31", {
      scroll: false,
    });
  });

  it("chip de bolha conta entidades agregadas, não eventos (2 NF-e da mesma usina → 1)", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    const nfes: PontoNfe[] = [
      { id: "nf-1", usinaId: "us-1", usinaNome: "Usina Alpha", latitude: -23.5, longitude: -46.6, quantidadeT: 10, dataNf: "2026-09-01" },
      { id: "nf-2", usinaId: "us-1", usinaNome: "Usina Alpha", latitude: -23.5, longitude: -46.6, quantidadeT: 5, dataNf: "2026-09-02" },
    ];

    render(
      // Janela explícita: sem ela vale "90 dias até hoje" e as datas fixas saem da janela com o tempo.
      <MapaCamadas camadas={CAMADAS_VAZIAS} analiticas={{ ...ANALITICAS_VAZIAS, nfe_usinas: nfes }} janela={JANELA_AMPLA} />
    );

    expect(screen.getByTestId("mapas-analitica-toggle-nfe_usinas").textContent).toMatch(
      /Recebimento de insumos \(1\)/
    );
  });

  it("chip de calor de aplicação conta eventos sob o filtro", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    const aplicacoes: PontoAplicacao[] = [
      { id: "apl-1", latitude: -23.5, longitude: -46.6, quantidadeT: 80, dataAplicacao: "2026-09-01" },
      { id: "apl-2", latitude: -23.6, longitude: -46.7, quantidadeT: 20, dataAplicacao: "2026-01-01" },
    ];

    const { rerender } = render(
      <MapaCamadas
        camadas={CAMADAS_VAZIAS}
        analiticas={{ ...ANALITICAS_VAZIAS, aplicacao_massa: aplicacoes }}
        janela={JANELA_AMPLA}
      />
    );

    expect(screen.getByTestId("mapas-analitica-toggle-aplicacao_massa").textContent).toMatch(
      /Aplicação de massa \(2\)/
    );

    // T-49: estreitar a janela é um novo render vindo do servidor (a URL
    // mudou), não mais um setState local.
    rerender(
      <MapaCamadas
        camadas={CAMADAS_VAZIAS}
        analiticas={{ ...ANALITICAS_VAZIAS, aplicacao_massa: aplicacoes }}
        janela={{ inicio: "2026-06-01", fim: "2026-12-31", truncada: false }}
      />
    );

    expect(screen.getByTestId("mapas-analitica-toggle-aplicacao_massa").textContent).toMatch(
      /Aplicação de massa \(1\)/
    );
  });

  it("chip da empreiteira resume unidades sob o filtro e volta a (0 etapas) fora do range", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    const etapas: PontoProducaoEtapa[] = [
      { id: "pe-1", latitude: -23.5, longitude: -46.6, unidade: "t", quantidade: 2.4, mesReferencia: "2026-09-01" },
      { id: "pe-2", latitude: -23.6, longitude: -46.7, unidade: "m3", quantidade: 350, mesReferencia: "2026-09-01" },
      { id: "pe-3", latitude: -23.7, longitude: -46.8, unidade: "m3", quantidade: 50, mesReferencia: "2026-09-01" },
    ];

    const { rerender } = render(
      <MapaCamadas
        camadas={CAMADAS_VAZIAS}
        analiticas={{ ...ANALITICAS_VAZIAS, producao_empreiteira: etapas }}
        janela={JANELA_AMPLA}
      />
    );

    const chip = screen.getByTestId("mapas-analitica-toggle-producao_empreiteira");
    expect(chip.textContent).toMatch(/Produção por empreiteira · 2,4 t · 400,0 m³ · 3 etapas/);

    // Janela fora do mês de referência das etapas — vinda do servidor.
    rerender(
      <MapaCamadas
        camadas={CAMADAS_VAZIAS}
        analiticas={{ ...ANALITICAS_VAZIAS, producao_empreiteira: etapas }}
        janela={{ inicio: "2026-10-01", fim: "2026-12-31", truncada: false }}
      />
    );

    expect(chip.textContent).toMatch(/Produção por empreiteira \(0 etapas\)/);
  });

  it("toggle analítico desliga a camada sem afetar as de entidade", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    render(
      <MapaCamadas
        camadas={CAMADAS_COM_DADOS}
        analiticas={{ ...ANALITICAS_VAZIAS, producao_usinas: [LOTE_1] }}
      />
    );

    fireEvent.click(screen.getByTestId("mapas-analitica-toggle-producao_usinas"));

    expect(screen.getByTestId("mapas-analitica-toggle-producao_usinas")).toHaveAttribute(
      "data-ativo",
      "false"
    );
    expect(screen.getByTestId("mapas-entidade-toggle-obras")).toHaveAttribute("data-ativo", "true");
  });

  it("T-49: botão de 24 meses navega para o teto, em vez de zerar o filtro", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");
    routerPush.mockClear();

    render(
      <MapaCamadas
        camadas={CAMADAS_VAZIAS}
        analiticas={{ ...ANALITICAS_VAZIAS, producao_usinas: [LOTE_1, LOTE_2] }}
        janela={JANELA_AMPLA}
      />
    );

    fireEvent.click(screen.getByTestId("mapas-filtro-temporal-maximo"));

    // Sempre com os dois parâmetros: uma URL sem `de`/`ate` cairia no padrão
    // de 90 dias, não em "tudo".
    const [url] = routerPush.mock.calls[0];
    expect(url).toMatch(/^\/mapas\?de=\d{4}-\d{2}-\d{2}&ate=\d{4}-\d{2}-\d{2}$/);
  });

  it("sem prop `janela`, cai no padrão de 90 dias — nunca em janela aberta", () => {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");

    // LOTE_2 é de janeiro/2026; o fallback de 90 dias não o alcança.
    render(
      <MapaCamadas
        camadas={CAMADAS_VAZIAS}
        analiticas={{ ...ANALITICAS_VAZIAS, producao_usinas: [LOTE_1, LOTE_2] }}
      />
    );

    expect(screen.getByTestId("mapas-analitica-toggle-producao_usinas").textContent).not.toMatch(
      /Produção de usinas \(2\)/
    );
  });
});

describe("MapaCamadas — balão do furo na camada Sondagens (T-281)", () => {
  const SONDAGENS: CamadasEntidadeData = {
    ...CAMADAS_VAZIAS,
    obras: [ponto("obra-1", "obras")],
    sondagens: [ponto("furo-1", "sondagens"), ponto("furo-2", "sondagens")],
  };
  const props = (id: string, shift = false) => ({
    features: [{ geometry: { type: "Point", coordinates: [-46.6, -23.5] }, properties: { label: `Ponto ${id}`, detalhe: null, href: `/sondagens/${id}`, ponto_id: id } }],
    originalEvent: { shiftKey: shift },
    point: { x: 1, y: 1 },
  });
  const instancia = () => mapa.instances[mapa.instances.length - 1];
  const disparar = (chave: string, p?: unknown) =>
    act(() => (instancia().layerHandlers[chave] ?? []).forEach((cb: any) => cb(p)));
  const disparaMapa = (tipo: string, p?: unknown) =>
    act(() => (instancia().handlers[tipo] ?? []).forEach((cb: any) => cb(p)));

  function montar() {
    vi.stubEnv("NEXT_PUBLIC_MAPTILER_KEY", "test");
    mapa.instances.length = 0;
    mapa.sobrePontos = false;
    const r = render(<MapaCamadas camadas={SONDAGENS} />);
    // Sondagens nasce desligada (acervo denso): o usuário liga a camada.
    fireEvent.click(screen.getByTestId("mapas-entidade-toggle-sondagens"));
    return r;
  }

  it("hover num furo mostra o balão; sair esconde", () => {
    montar();
    disparar("mouseenter:camada-layer-sondagens", props("furo-1"));
    const c = screen.getByTestId("cartao");
    expect(c).toHaveAttribute("data-id", "furo-1");
    expect(c).toHaveAttribute("data-fixado", "false");
    expect(c).toHaveAttribute("data-previa", "Ponto furo-1");
    expect(screen.getByRole("region", { name: "Furo de sondagem" })).toBeInTheDocument();
    disparar("mouseleave:camada-layer-sondagens");
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("D1: sair do mapa por cima do furo limpa o hover; o balão fixado fica", () => {
    montar();
    disparar("mouseenter:camada-layer-sondagens", props("furo-1"));
    expect(screen.getByTestId("cartao")).toBeInTheDocument();
    fireEvent.mouseLeave(screen.getByTestId("mapas-entidade-wrap"));
    expect(screen.queryByTestId("cartao")).toBeNull();
    disparar("click:camada-layer-sondagens", props("furo-2"));
    fireEvent.mouseLeave(screen.getByTestId("mapas-entidade-wrap"));
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-fixado", "true");
  });

  it("clique fixa (primeiro toque no celular) e não cria popup de DOM", () => {
    montar();
    disparar("click:camada-layer-sondagens", props("furo-2"));
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-id", "furo-2");
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-fixado", "true");
    disparar("mouseenter:camada-layer-sondagens", props("furo-1"));
    expect(screen.getByTestId("cartao")).toHaveAttribute("data-id", "furo-2");
  });

  it("clique em mapa vazio, Fechar e Escape limpam", () => {
    montar();
    disparar("click:camada-layer-sondagens", props("furo-1"));
    mapa.sobrePontos = true;
    disparaMapa("click", { point: { x: 1, y: 1 } });
    expect(screen.getByTestId("cartao")).toBeInTheDocument();
    mapa.sobrePontos = false;
    disparaMapa("click", { point: { x: 9, y: 9 } });
    expect(screen.queryByTestId("cartao")).toBeNull();

    disparar("click:camada-layer-sondagens", props("furo-1"));
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByTestId("cartao")).toBeNull();

    disparar("click:camada-layer-sondagens", props("furo-1"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("desligar a camada Sondagens tira o balão", () => {
    montar();
    disparar("click:camada-layer-sondagens", props("furo-1"));
    fireEvent.click(screen.getByTestId("mapas-entidade-toggle-sondagens"));
    expect(screen.queryByTestId("cartao")).toBeNull();
  });

  it("as outras camadas seguem com popup: clique numa obra não abre o balão do furo", () => {
    montar();
    disparar("click:camada-layer-obras", props("obra-1"));
    expect(screen.queryByTestId("cartao")).toBeNull();
  });
});
