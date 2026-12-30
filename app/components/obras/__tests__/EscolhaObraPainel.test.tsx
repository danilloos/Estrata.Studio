import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import type { ObraEscolha } from "@/lib/domain/obra/escolha";

const h = vi.hoisted(() => ({
  replace: vi.fn(),
  refresh: vi.fn(),
  search: "",
  entrar: vi.fn(),
  logout: vi.fn(),
  limparOffline: vi.fn(),
  mapaObras: [] as unknown[],
  carregarPontos: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: h.replace, refresh: h.refresh }),
  usePathname: () => "/obras",
  useSearchParams: () => new URLSearchParams(h.search),
}));
vi.mock("next/dynamic", () => ({
  default: () =>
    function MapaStub(p: {
      obras: { id: string }[]; onDestacar: (id: string | null) => void; vista?: string; pontos?: unknown[];
      onMudarVista?: (v: "obras" | "materiais") => void; onAbrirPonto?: (a: unknown) => void;
      onAlternarTipo?: (t: string) => void;
    }) {
      h.mapaObras.push(p.obras);
      return (
        <div data-testid="mapa" data-ids={p.obras.map((o) => o.id).join(",")} data-vista={p.vista} data-pontos={p.pontos?.length ?? 0}>
          <button type="button" onClick={() => p.onDestacar("x")}>destacar-stub</button>
          <button type="button" onClick={() => p.onMudarVista?.("materiais")}>materiais-stub</button>
          <button type="button" onClick={() => p.onMudarVista?.("obras")}>obras-stub</button>
          <button type="button" onClick={() => p.onAlternarTipo?.("oae")}>tipo-stub</button>
          <button type="button" onClick={() => p.onAbrirPonto?.({ tipo: "entrar", obraId: "x", href: "/usinas/u1" })}>abrir-stub</button>
        </div>
      );
    },
}));
vi.mock("@/lib/offline/logout", () => ({
  sairManual: async () => { if (await h.limparOffline()) await h.logout(); },
}));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: h.entrar, carregarPontosAction: h.carregarPontos }));

import { EscolhaObraPainel, type EscolhaObraPainelProps } from "../EscolhaObraPainel";

const obra = (p: Partial<ObraEscolha> & { id: string }): ObraEscolha => ({
  nome: `Obra ${p.id}`, codigo: null, role: "operador", situacao: "ativo",
  projeto_id: "p1", projeto_nome: "Concessão Exemplo", ponto: null, faixas: [], tipo_rotulo: null, tipo_chave: null, ...p,
});

const PONTO = {
  id: "s1", camada: "furos", titulo: "SP-01", codigo: "SP-01", detalhe: null, rodovia: null, km: null,
  coord: [-39, -9], projeto_id: "p1", obra_id: null, furo_tipo: "spt", furo_status: null, furo_origem: null,
  jazida_status: null, jazida_conf: null,
} as const;

// T-281: a primeira tela agora é o nível de concessão/lote; com uma só concessão e sem lotes
// cadastrados os níveis são pulados e a lista de obras aparece direto, como estes testes esperam.
const OBRAS = [
  obra({ id: "x" }),
  obra({ id: "y", situacao: "pausado" }),
];
const OBRAS_2_CONCESSOES = [
  obra({ id: "x" }),
  obra({ id: "y", situacao: "pausado", projeto_id: "p2", projeto_nome: "Outra" }),
];
const NIVEIS_VAZIOS = { projetos: [], lotes: [], ths: [] };

function setup(p: Partial<EscolhaObraPainelProps> = {}) {
  return render(
    <EscolhaObraPainel
      obras={OBRAS}
      niveis={NIVEIS_VAZIOS}
      nextPath="/home"
      podeConfigurar={false}
      userEmail="ana@x.com"
      obraAtiva={null}
      {...p}
    />,
  );
}

let replaceState: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.clearAllMocks();
  h.mapaObras.length = 0;
  h.search = "";
  h.carregarPontos.mockResolvedValue({ ok: true, pontos: [PONTO] });
  replaceState = vi.spyOn(window.history, "replaceState").mockImplementation(() => {});
});

describe("EscolhaObraPainel", () => {
  it("desmarcar 'Pausada' escreve situacao=ativo na URL e encolhe a lista", () => {
    setup();
    expect(screen.getByText("2 de 2 obras")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: /Pausada/ }));
    expect(replaceState).toHaveBeenCalledWith(null, "", "/obras?situacao=ativo");
    expect(h.replace).not.toHaveBeenCalled();
    expect(screen.getByText("1 de 2 obras")).toBeInTheDocument();
    expect(screen.getByTestId("mapa")).toHaveAttribute("data-ids", "x");
  });

  it("preserva next da URL ao escrever filtros", () => {
    h.search = "next=%2Ffichas";
    setup();
    fireEvent.click(screen.getByRole("checkbox", { name: /Pausada/ }));
    const url = replaceState.mock.calls[0][2] as string;
    expect(new URLSearchParams(url.split("?")[1]).get("next")).toBe("/fichas");
    expect(new URLSearchParams(url.split("?")[1]).get("situacao")).toBe("ativo");
  });

  it("filtro padrão volta a URL sem query", () => {
    h.search = "situacao=ativo";
    setup();
    fireEvent.click(screen.getByRole("checkbox", { name: /Pausada/ }));
    expect(replaceState).toHaveBeenCalledWith(null, "", "/obras");
  });

  it("filtro inicial vem da URL", () => {
    h.search = "situacao=pausado";
    setup();
    expect(screen.getByText("1 de 2 obras")).toBeInTheDocument();
  });

  it("concessão velha na URL é ignorada (lista não fica vazia)", () => {
    h.search = "concessao=nao-existe";
    setup({ obras: OBRAS_2_CONCESSOES.map((o) => ({ ...o, projeto_id: "p1" })) });
    expect(screen.getByText("2 de 2 obras")).toBeInTheDocument();
  });

  it("concessão válida na URL filtra (T-281: o total conta as obras do nível, não as de tudo)", () => {
    h.search = "concessao=p2&situacao=ativo,pausado";
    setup({ obras: OBRAS_2_CONCESSOES });
    expect(screen.getByText("1 de 1 obra")).toBeInTheDocument();
  });

  it("'Entrar na obra X' chama a action com (id, nextPath)", async () => {
    h.entrar.mockReturnValue(new Promise(() => {}));
    setup({ nextPath: "/fichas" });
    fireEvent.click(screen.getByRole("button", { name: "Entrar na obra Obra x" }));
    expect(h.entrar).toHaveBeenCalledWith("x", "/fichas");
  });

  it("erro da action aparece e reabilita os botões", async () => {
    h.entrar.mockResolvedValue({ ok: false, error: "Sem acesso" });
    setup();
    const botao = screen.getByRole("button", { name: "Entrar na obra Obra x" });
    fireEvent.click(botao);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sem acesso");
    await waitFor(() => expect(botao).toBeEnabled());
  });

  it("rejeição inesperada da action mostra aviso e reabilita os botões", async () => {
    h.entrar.mockRejectedValue(new Error("falha de rede"));
    setup();
    const botao = screen.getByRole("button", { name: "Entrar na obra Obra x" });
    fireEvent.click(botao);
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível entrar na obra agora.");
    await waitFor(() => expect(botao).toBeEnabled());
  });

  it("redirect do Next lançado pela action não vira erro (navegação segue)", async () => {
    h.entrar.mockRejectedValue(Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;push;/home;307;" }));
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Entrar na obra Obra x" }));
    await waitFor(() => expect(h.entrar).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("mudar só a obra destacada não troca a referência de obras enviada ao mapa", () => {
    setup();
    const antes = h.mapaObras.at(-1);
    fireEvent.click(screen.getByRole("button", { name: "destacar-stub" }));
    expect(h.mapaObras.length).toBeGreaterThan(1);
    expect(h.mapaObras.at(-1)).toBe(antes);
  });

  it("conteúdo fica num landmark main", () => {
    setup();
    expect(screen.getByRole("main")).toContainElement(screen.getByTestId("mapa"));
  });

  it("cabeçalho mostra e-mail, e 'Voltar para a obra atual' só com obra ativa", () => {
    const { unmount } = setup();
    expect(screen.getByRole("button", { name: "Conta de ana@x.com" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Voltar para a obra atual" })).toBeNull();
    unmount();
    setup({ obraAtiva: { id: "x", projeto_id: "p1" } });
    expect(screen.getByRole("link", { name: "Voltar para a obra atual" })).toHaveAttribute("href", "/home");
  });

  it("'Sair' limpa dados offline e chama logoutAction", async () => {
    h.limparOffline.mockResolvedValue(true);
    setup();
    fireEvent.click(screen.getByRole("button", { name: "Conta de ana@x.com" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sair" }));
    await waitFor(() => expect(h.logout).toHaveBeenCalled());
    expect(h.limparOffline).toHaveBeenCalled();
  });

  it("0 obras: mensagem + tentar novamente; sem link de configurar sem permissão", () => {
    setup({ obras: [] });
    expect(screen.getByText(/Sua conta não tem obras vinculadas ainda/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(h.refresh).toHaveBeenCalled();
    expect(screen.queryByRole("link", { name: "Configurar concessão" })).toBeNull();
  });

  it("0 obras com podeConfigurar: link para /admin/implantacao", () => {
    setup({ obras: [], podeConfigurar: true });
    const header = screen.getByRole("link", { name: "Configurar concessão" });
    expect(header).toHaveAttribute("href", "/admin/implantacao");
    expect(within(document.body).queryByTestId("mapa")).toBeNull();
  });

  it("T-210: link 'Dashboard geral' só para quem pode ver o painel", () => {
    const { unmount } = setup({ podeVerPainel: true });
    expect(screen.getByRole("link", { name: "Dashboard geral" })).toHaveAttribute("href", "/painel");
    unmount();
    setup({ podeVerPainel: false });
    expect(screen.queryByRole("link", { name: "Dashboard geral" })).toBeNull();
  });

  it("T-210: rodapé com a marca PaviTrack.Studio e logos do cliente no topo", () => {
    setup({ marca: { tenantNome: "Concessionária Exemplo", tenantLogoUrl: null, concessoes: [] } });
    expect(within(screen.getByRole("contentinfo")).getByRole("img", { name: "PaviTrack.Studio" })).toBeInTheDocument();
    expect(screen.getByRole("banner")).toHaveTextContent("Concessionária Exemplo");
  });

  describe("vista de materiais (T-212)", () => {
    const ultimaUrl = () => replaceState.mock.calls.at(-1)?.[2] as string;

    it("trocar para materiais carrega uma vez, mostra os pontos e grava vista na URL", async () => {
      setup();
      fireEvent.click(screen.getByRole("button", { name: "materiais-stub" }));
      expect(h.carregarPontos).toHaveBeenCalledTimes(1);
      expect(await screen.findByRole("heading", { name: "1 de 1 pontos" })).toBeInTheDocument();
      expect(screen.getByTestId("mapa")).toHaveAttribute("data-vista", "materiais");
      expect(screen.getByTestId("mapa")).toHaveAttribute("data-pontos", "1");
      expect(ultimaUrl()).toContain("vista=materiais");
      fireEvent.click(screen.getByRole("button", { name: "obras-stub" }));
      fireEvent.click(screen.getByRole("button", { name: "materiais-stub" }));
      expect(h.carregarPontos).toHaveBeenCalledTimes(1);
    });

    it("falha mostra alerta e tentar de novo; voltar a obras ainda lista as obras", async () => {
      h.carregarPontos.mockResolvedValueOnce({ ok: false });
      setup();
      fireEvent.click(screen.getByRole("button", { name: "materiais-stub" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível carregar os pontos.");
      fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
      expect(h.carregarPontos).toHaveBeenCalledTimes(2);
      fireEvent.click(screen.getByRole("button", { name: "obras-stub" }));
      expect(screen.getByText("2 de 2 obras")).toBeInTheDocument();
    });

    it("pontosIniciais evita a action", () => {
      h.search = "vista=materiais";
      setup({ pontosIniciais: [PONTO as never] });
      expect(h.carregarPontos).not.toHaveBeenCalled();
      expect(screen.getByRole("heading", { name: "1 de 1 pontos" })).toBeInTheDocument();
    });

    it("URL restaura vista e filtros de pontos", () => {
      h.search = "vista=materiais&camadas=usinas&furo_tipo=spt";
      setup({ pontosIniciais: [PONTO as never] });
      expect(screen.getByRole("heading", { name: "0 de 1 pontos" })).toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: "SPT (percussão)" })).toBeChecked();
    });

    it("lixo na URL cai na vista de obras sem quebrar", () => {
      h.search = "vista=x&camadas=y";
      setup();
      expect(screen.getByTestId("mapa")).toHaveAttribute("data-vista", "obras");
      expect(screen.getByText("2 de 2 obras")).toBeInTheDocument();
    });

    it("Entrar na obra e abrir chama a action com o destino do ponto", () => {
      h.entrar.mockReturnValue(new Promise(() => {}));
      setup();
      fireEvent.click(screen.getByRole("button", { name: "abrir-stub" }));
      expect(h.entrar).toHaveBeenCalledWith("x", "/usinas/u1");
    });

    it("clique na legenda de tipo grava tipo= na URL", () => {
      setup();
      fireEvent.click(screen.getByRole("button", { name: "tipo-stub" }));
      expect(ultimaUrl()).toContain("tipo=oae");
    });
  });
});
