import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NIVEIS, NIVEIS_P, OBRAS_N, OBRAS_P, obraN } from "./_fixtura_niveis";

// URL reativa: pushState/replaceState atualizam o que `useSearchParams` devolve, como o Next 15 faz.
const h = vi.hoisted(() => ({
  store: { search: "", subs: new Set<() => void>() },
  mapa: [] as Record<string, unknown>[],
}));
const mudarUrl = (url: string | null | undefined) => {
  h.store.search = (url ?? "").split("?")[1] ?? "";
  h.store.subs.forEach((f) => f());
};

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
    usePathname: () => "/obras",
    useSearchParams: () => {
      const s = useSyncExternalStore((cb) => { h.store.subs.add(cb); return () => h.store.subs.delete(cb); }, () => h.store.search, () => h.store.search);
      return new URLSearchParams(s);
    },
  };
});
vi.mock("next/dynamic", () => ({
  default: () =>
    function MapaStub(p: Record<string, unknown> & {
      obras: { id: string }[]; nivel?: string; caixaNivel?: unknown; dicasNivel?: Record<string, string>;
      onEntrarNivel?: (a: { projetoId: string; loteChave: string; thId: string }) => void; niveisGeo?: { features: unknown[] };
    }) {
      h.mapa.push(p);
      return (
        <div data-testid="mapa" data-nivel={p.nivel} data-ids={p.obras.map((o) => o.id).join(",")} data-linhas={p.niveisGeo?.features.length ?? -1}>
          <button type="button" onClick={() => p.onEntrarNivel?.({ projetoId: "p1", loteChave: "L1", thId: "t1" })}>nivel-stub</button>
        </div>
      );
    },
}));
vi.mock("@/lib/offline/logout", () => ({ sairManual: vi.fn() }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn(), carregarPontosAction: vi.fn() }));

import { EscolhaObraPainel, type EscolhaObraPainelProps } from "../EscolhaObraPainel";

let push: ReturnType<typeof vi.spyOn>;
let replace: ReturnType<typeof vi.spyOn>;

function setup(p: Partial<EscolhaObraPainelProps> = {}) {
  return render(
    <EscolhaObraPainel obras={OBRAS_N} niveis={NIVEIS} nextPath="/home" podeConfigurar={false} userEmail="a@x.com" obraAtiva={null} {...p} />,
  );
}
const trilha = () => screen.getByRole("navigation", { name: "Níveis da escolha" });
const ultimoPush = () => push.mock.calls.at(-1)?.[2] as string;

beforeEach(() => {
  vi.clearAllMocks();
  h.store.search = "";
  h.mapa.length = 0;
  push = vi.spyOn(window.history, "pushState").mockImplementation((_d, _t, url) => mudarUrl(url as string));
  replace = vi.spyOn(window.history, "replaceState").mockImplementation((_d, _t, url) => mudarUrl(url as string));
});

describe("EscolhaObraPainel por níveis (T-281)", () => {
  it("abre no nível de lote com a palavra do cliente, contagens e o grupo 'Toda a concessão'", () => {
    setup();
    expect(screen.getByRole("heading", { name: "Zonas" })).toBeInTheDocument();
    const z1 = screen.getByRole("button", { name: /Zona Z01/ });
    expect(z1).toHaveTextContent("2 trechos homogêneos · 3 obras");
    expect(screen.getByRole("button", { name: /Toda a concessão/ })).toHaveTextContent("1 obra");
    expect(screen.getByTestId("mapa")).toHaveAttribute("data-nivel", "lote");
    expect(screen.queryByText(/de \d+ obras/)).toBeNull();
  });

  it("descer um nível faz pushState (Back volta), filtra a lista, anuncia e leva o foco ao cabeçalho", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Zona Z01/ }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(ultimoPush()).toBe("/obras?lote=L1");
    expect(replace).not.toHaveBeenCalled();
    const titulo = screen.getByRole("heading", { name: "Trechos homogêneos" });
    expect(document.activeElement).toBe(titulo);
    expect(screen.getByRole("status")).toHaveTextContent("Zona Z01 · Norte: 2 trechos homogêneos");
    expect(screen.getByRole("button", { name: /TH01/ })).toHaveTextContent("BR-116/BA km 0,0–10,0");
    expect(screen.getByRole("button", { name: /TH01/ })).toHaveTextContent("2 obras · 1 acesso");

    fireEvent.click(screen.getByRole("button", { name: /TH01/ }));
    expect(ultimoPush()).toBe("/obras?lote=L1&th=t1");
    expect(screen.getByRole("heading", { name: "2 de 2 obras" })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("TH01: 2 obras");
    expect(screen.getByTestId("mapa")).toHaveAttribute("data-nivel", "obra");
    expect(screen.getByTestId("mapa")).toHaveAttribute("data-ids", "o1,o2");
  });

  it("botão Voltar do navegador (a URL volta) devolve um nível; o estado vem da URL", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Zona Z01/ }));
    fireEvent.click(screen.getByRole("button", { name: /TH01/ }));
    act(() => mudarUrl("/obras?lote=L1"));
    expect(screen.getByRole("heading", { name: "Trechos homogêneos" })).toBeInTheDocument();
    act(() => mudarUrl("/obras"));
    expect(screen.getByRole("heading", { name: "Zonas" })).toBeInTheDocument();
  });

  it("obra mostra '+N acessos' e nunca lista o acesso", () => {
    h.store.search = "lote=L1&th=t1";
    setup();
    expect(screen.getByText("+1 acesso")).toBeInTheDocument();
    expect(screen.queryByText("Obra ac1")).toBeNull();
    expect(screen.getByText("Obra o1")).toBeInTheDocument();
  });

  it("nível com um só item é pulado e não vai para a URL; a trilha mostra o nível pulado como texto", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Zona Z02/ }));
    expect(ultimoPush()).toBe("/obras?lote=L2");
    expect(screen.getByRole("heading", { name: "1 de 1 obra" })).toBeInTheDocument();
    const t = trilha();
    expect(within(t).getByText("TH03")).toHaveAttribute("aria-current", "page");
    expect(within(t).queryByRole("button", { name: /Zona Z02/ })).toBeNull();
    expect(within(t).getByText(/Zona Z02/)).toBeInTheDocument();
  });

  it("deep link vai direto ao nível de obra", () => {
    h.store.search = "lote=L1&th=t2";
    setup();
    expect(screen.getByRole("heading", { name: "1 de 1 obra" })).toBeInTheDocument();
    expect(screen.getByText("Obra o3")).toBeInTheDocument();
  });

  it("id vencido ou desconhecido na URL é ignorado", () => {
    h.store.search = "lote=nao-existe&th=x";
    setup();
    expect(screen.getByRole("heading", { name: "Zonas" })).toBeInTheDocument();
    h.store.search = "lote=L1&th=nao-existe";
    setup();
    expect(screen.getAllByRole("heading", { name: "Trechos homogêneos" })).toHaveLength(1);
  });

  it("grupo 'Toda a concessão' leva às obras sem TH", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Toda a concessão/ }));
    expect(ultimoPush()).toBe("/obras?lote=concessao");
    expect(screen.getByText("Obra o7")).toBeInTheDocument();
  });

  it("filtros seguem com replaceState, mantêm o nível e mudam as contagens", () => {
    h.store.search = "lote=L1";
    setup();
    fireEvent.click(screen.getByRole("checkbox", { name: /Pausada/ }));
    expect(push).not.toHaveBeenCalled();
    expect(replace.mock.calls.at(-1)?.[2]).toBe("/obras?situacao=ativo&lote=L1");
    expect(screen.getByRole("button", { name: /TH01/ })).toHaveTextContent("1 obra · 1 acesso");
  });

  it("lote sem obra sob o filtro fica desabilitado", () => {
    h.store.search = "km_de=20&km_ate=26";
    setup();
    expect(screen.getByRole("button", { name: /Zona Z01/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Zona Z02/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /Zona Z01/ })).toHaveTextContent("Nenhuma obra com estes filtros");
  });

  it("Limpar filtros mantém o nível", () => {
    h.store.search = "lote=L2&q=zzz";
    setup();
    expect(screen.getByText("Nenhuma obra desta zona passa nos filtros.")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Limpar filtros" })[0]);
    expect(push).not.toHaveBeenCalled();
    expect(h.store.search).toBe("lote=L2");
  });

  it("clique numa linha do mapa faz a mesma descida que o clique na lista", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: "nivel-stub" }));
    expect(ultimoPush()).toBe("/obras?lote=L1");
    fireEvent.click(screen.getByRole("button", { name: "nivel-stub" }));
    expect(ultimoPush()).toBe("/obras?lote=L1&th=t1");
  });

  it("o mapa recebe linhas dos níveis, caixa e dicas por grupo", () => {
    setup();
    const p = h.mapa.at(-1)!;
    expect((p.niveisGeo as { features: unknown[] }).features).toHaveLength(3);
    expect(p.caixaNivel).toEqual([[-40, -12], [-39, -9]]);
    expect(p.dicasNivel).toMatchObject({ "p1|L1": "Zona Z01 · 2 trechos · 3 obras", "p1|L2": "Zona Z02 · 1 trecho · 1 obra" });
  });

  it("breadcrumb: ancestral volta um nível com pushState", () => {
    h.store.search = "lote=L1&th=t1";
    setup();
    fireEvent.click(within(trilha()).getByRole("button", { name: /Zona Z01/ }));
    expect(ultimoPush()).toBe("/obras?lote=L1");
    expect(screen.getByRole("heading", { name: "Trechos homogêneos" })).toBeInTheDocument();
  });

  describe("duas concessões", () => {
    const outra = obraN({ id: "q1", projeto_id: "p2", projeto_nome: "Outra", tipo_chave: null });
    const niveis2 = { ...NIVEIS, projetos: [...NIVEIS.projetos, { id: "p2", rotulo_lote: "Lote" }] };
    const dois = () => setup({ obras: [...OBRAS_N, outra], niveis: niveis2 });

    it("o primeiro nível é a concessão; escolher uma pula os níveis com um só item", () => {
      dois();
      expect(screen.getByRole("heading", { name: "Concessões" })).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Outra/ }));
      expect(ultimoPush()).toBe("/obras?concessao=p2");
      expect(screen.getByText("Obra q1")).toBeInTheDocument();
      expect(within(trilha()).getByRole("button", { name: "Todas as concessões" })).toBeInTheDocument();
    });

    it("'Todas as concessões' na trilha volta ao topo (URL sem parâmetros)", () => {
      h.store.search = "concessao=p2";
      dois();
      fireEvent.click(within(trilha()).getByRole("button", { name: "Todas as concessões" }));
      expect(ultimoPush()).toBe("/obras");
      expect(screen.getByRole("heading", { name: "Concessões" })).toBeInTheDocument();
    });

    it("o seletor de concessão dos filtros é o mesmo nível: faz pushState", () => {
      dois();
      fireEvent.change(screen.getByLabelText(/Concessão/), { target: { value: "p2" } });
      expect(ultimoPush()).toBe("/obras?concessao=p2");
    });
  });
});

describe("T-282: pacote de acessos na escolha", () => {
  const setupP = () => setup({ obras: OBRAS_P, niveis: NIVEIS_P });

  it("nível de obra: depois das obras vem a linha 'Acessos do TH02' com o resumo e 'Ver acessos'", () => {
    h.store.search = "lote=L1&th=t2";
    setupP();
    expect(screen.getByRole("heading", { name: "1 de 1 obra" })).toBeInTheDocument();
    const itens = screen.getAllByRole("listitem");
    expect(itens.at(-1)).toHaveTextContent("Acessos do TH02");
    expect(itens.at(-1)).toHaveTextContent("2 acessos · 1 com localização provisória");
    expect(screen.queryByText("Obra pk1")).toBeNull();
    // o mapa recebe as obras e os acessos do pacote
    expect(screen.getByTestId("mapa")).toHaveAttribute("data-ids", "o3,pk1,pk2");
  });

  it("trecho sem pacote não mostra a linha", () => {
    h.store.search = "lote=L1&th=t1";
    setupP();
    expect(screen.queryByRole("button", { name: "Ver acessos" })).toBeNull();
  });

  it("'Ver acessos' faz pushState com pacote=1 (Voltar devolve o nível de obra) e lista os acessos", () => {
    h.store.search = "lote=L1&th=t2";
    setupP();
    fireEvent.click(screen.getByRole("button", { name: "Ver acessos" }));
    expect(push).toHaveBeenCalledTimes(1);
    expect(ultimoPush()).toBe("/obras?lote=L1&th=t2&pacote=1");
    expect(screen.getByRole("heading", { name: "2 de 2 acessos" })).toBeInTheDocument();
    expect(screen.getByText("Obra pk1")).toBeInTheDocument();
    expect(screen.getByText("Obra pk2")).toBeInTheDocument();
    expect(screen.queryByText("Obra o3")).toBeNull();
    expect(screen.getAllByText("Localização provisória")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: /^Entrar na obra/ })).toHaveLength(2);
    expect(screen.getByText(/Acessos do TH02 · BR-116\/BA km 10,0–20,0/)).toBeInTheDocument();
    expect(screen.getByTestId("mapa")).toHaveAttribute("data-nivel", "pacote");
    expect(screen.getByTestId("mapa")).toHaveAttribute("data-ids", "pk1,pk2");
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "2 de 2 acessos" }));
    expect(screen.getByRole("status")).toHaveTextContent("Acessos do TH02: 2 acessos");
    act(() => mudarUrl("/obras?lote=L1&th=t2"));
    expect(screen.getByRole("heading", { name: "1 de 1 obra" })).toBeInTheDocument();
  });

  it("trilha do pacote: 'Acessos do TH02' é o atual e o trecho volta à lista de obras", () => {
    h.store.search = "lote=L1&th=t2&pacote=1";
    setupP();
    expect(within(trilha()).getByText("Acessos do TH02")).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(trilha()).getByRole("button", { name: "TH02" }));
    expect(ultimoPush()).toBe("/obras?lote=L1&th=t2");
    expect(screen.getByText("Obra o3")).toBeInTheDocument();
  });

  it("zona só de acessos (ZN09): linha habilitada com '2 trechos homogêneos · 2 acessos'", () => {
    setupP();
    const z9 = screen.getByRole("button", { name: /Zona Z09/ });
    expect(z9).toBeEnabled();
    expect(z9).toHaveTextContent("2 trechos homogêneos · 2 acessos");
  });

  it("trecho só de pacote pula a lista de obras: cai em 'Acessos do TH40' e o trecho vira texto", () => {
    h.store.search = "lote=L9";
    setupP();
    fireEvent.click(screen.getByRole("button", { name: /TH40/ }));
    expect(ultimoPush()).toBe("/obras?lote=L9&th=t40");
    expect(screen.getByRole("heading", { name: "1 de 1 acesso" })).toBeInTheDocument();
    expect(screen.getByText("Obra z40")).toBeInTheDocument();
    expect(screen.getByText("Localização provisória")).toBeInTheDocument();
    expect(within(trilha()).getByText("TH40")).not.toHaveAttribute("aria-current");
    expect(within(trilha()).queryByRole("button", { name: "TH40" })).toBeNull();
    expect(within(trilha()).getByText("Acessos do TH40")).toHaveAttribute("aria-current", "page");
  });

  it("Entrar num acesso do pacote chama o mesmo fluxo de entrar da obra", () => {
    h.store.search = "lote=L9&th=t40";
    setupP();
    expect(screen.getByRole("button", { name: "Entrar na obra Obra z40" })).toBeEnabled();
  });
});
