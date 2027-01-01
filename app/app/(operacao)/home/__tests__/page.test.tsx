import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CadastroPendente } from "@/lib/domain/cadastro_pendente";

/** T-281 G: bloco "Acessos desta obra" e aviso "Este acesso faz parte da obra …" na home. */
const h = vi.hoisted(() => ({
  obraAtiva: "o1" as string | null,
  verRelatorios: true,
  verLotes: true,
  podeVerRelatorios: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  podeVerLotes: vi.fn<(obra?: string | null) => Promise<boolean>>(),
  podeCancelar: vi.fn<(projeto: string) => Promise<boolean>>(),
  avisosRecebimento: vi.fn<(projeto: string) => Promise<number>>(),
  avisosAmostra: vi.fn<(projeto: string) => Promise<number>>(),
  podeValidar: vi.fn<(obra: string) => Promise<boolean>>(),
  gmmMudada: vi.fn<(obra: string) => Promise<{ id: string; codigo: string }[]>>(),
  avisoLigante: vi.fn<() => Promise<{ saldoBaixo: number; divergencia: number } | "indisponivel" | null>>(),
  cadastros: vi.fn<(obra: string | null) => Promise<CadastroPendente[] | null>>(),
  atalhos: [] as { href: string }[],
  getHomeKpis: vi.fn<(obra: string, ver?: boolean) => Promise<object>>(),
  getObraNc: vi.fn<(obra: string, ver?: boolean) => Promise<object | null>>(),
  getHomeCadeia: vi.fn<(obra: string, ver?: boolean) => Promise<object[]>>(),
  verRelatoriosDoMapa: undefined as boolean | undefined,
  acessos: { acessos: [], principal: null } as {
    acessos: { id: string; nome: string; km: string | null; provisoria?: boolean }[];
    principal: { id: string; nome: string } | null;
    pacote?: { rotulo: string; codigo: string; irmaos: { id: string; nome: string; km: string | null; provisoria?: boolean }[] } | null;
    provisoria?: boolean;
  },
}));

vi.mock("@/lib/auth", () => ({
  getActiveObraId: async () => h.obraAtiva,
  ehSoLaboratorio: async () => false,
  podeEscrever: async () => true,
  podeVerRelatorios: (obra?: string | null) => h.podeVerRelatorios(obra),
  podeVerLotes: (obra?: string | null) => h.podeVerLotes(obra),
  podeCancelarRemessa: (projeto: string) => h.podeCancelar(projeto),
  podeValidarFicha: (obra: string) => h.podeValidar(obra),
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { nome: "Obra 1", projeto_id: "p1" } }) }) }) }),
  }),
}));
vi.mock("@/lib/home/queries", () => ({
  getHomeKpis: (obra: string, ver?: boolean) => h.getHomeKpis(obra, ver),
  getHomeCadeia: (obra: string, ver?: boolean) => h.getHomeCadeia(obra, ver),
  getHomeAlertas: async () => [],
  getHomeTrechos: async () => [],
  getHomeAcessos: async () => h.acessos,
}));
vi.mock("@/lib/amostra_campo/queries", () => ({ avisosDeAmostra: (projeto: string) => h.avisosAmostra(projeto) }));
vi.mock("@/lib/testemunho/recebimento", () => ({ avisosDeRecebimento: (projeto: string) => h.avisosRecebimento(projeto) }));
vi.mock("@/lib/ficha/gmm_leitura", () => ({ fichasComGmmMudada: (obra: string) => h.gmmMudada(obra) }));
vi.mock("@/lib/cadastro/pendentes", () => ({ cadastrosPendentes: (obra: string | null) => h.cadastros(obra) }));
vi.mock("@/lib/ligante_conta/aviso", () => ({ contasComAviso: () => h.avisoLigante() }));
vi.mock("@/lib/mapas/queries", () => ({ getObraNc: (obra: string, ver?: boolean) => h.getObraNc(obra, ver) }));
vi.mock("@/lib/tarefa/queries", () => ({ countTarefasAtivasUsuario: async () => 0 }));
vi.mock("@/components/home/HomeMapFirst", () => ({
  HomeMapFirst: (p: { atalhos: { href: string }[]; verRelatorios?: boolean }) => {
    h.atalhos = p.atalhos;
    h.verRelatoriosDoMapa = p.verRelatorios;
    return <div data-testid="home-map-first" />;
  },
}));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn() }));

import HomePage from "../page";

async function renderizar(aviso?: string) {
  render(await HomePage({ searchParams: Promise.resolve(aviso ? { aviso } : {}) }));
}

const TEXTO_AVISO = "Seu perfil não tem acesso a fichas, indicadores e não conformidades.";

beforeEach(() => {
  h.obraAtiva = "o1";
  h.verRelatorios = true;
  h.verLotes = true;
  h.podeVerRelatorios.mockReset().mockImplementation(async () => h.verRelatorios);
  h.podeVerLotes.mockReset().mockImplementation(async () => h.verLotes);
  h.podeCancelar.mockReset().mockResolvedValue(true);
  h.avisosRecebimento.mockReset().mockResolvedValue(0);
  h.avisosAmostra.mockReset().mockResolvedValue(0);
  h.podeValidar.mockReset().mockResolvedValue(true);
  h.gmmMudada.mockReset().mockResolvedValue([]);
  h.avisoLigante.mockReset().mockResolvedValue(null);
  h.cadastros.mockReset().mockResolvedValue([]);
  h.getHomeKpis.mockReset().mockResolvedValue({});
  h.getObraNc.mockReset().mockResolvedValue(null);
  h.getHomeCadeia.mockReset().mockResolvedValue([]);
  h.verRelatoriosDoMapa = undefined;
  h.acessos = { acessos: [], principal: null };
});

describe("/home: cadastros que faltam", () => {
  it("mostra o que trava o trabalho da pessoa na obra ativa; leitura que falhou é dita; sem nada, sem aviso", async () => {
    h.cadastros.mockResolvedValue([{ tipo: "sem_usina", itens: [], posso_resolver: true, resolvem: ["Ana"] }]);
    const { unmount } = render(await HomePage({}));
    expect(h.cadastros).toHaveBeenCalledWith("o1");
    expect(screen.getByRole("heading", { name: "Cadastros que faltam" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir as usinas" })).toHaveAttribute("href", "/usinas");
    unmount();
    h.cadastros.mockResolvedValue(null);
    const falhou = render(await HomePage({}));
    expect(screen.getByText(/Não foi possível conferir os cadastros/)).toBeInTheDocument();
    falhou.unmount();
    h.cadastros.mockResolvedValue([]);
    render(await HomePage({}));
    expect(screen.queryByTestId("cadastros-pendentes")).toBeNull();
  });
});

describe("/home — acessos (T-281 G)", () => {
  it("obra principal com acessos: mostra o bloco 'Acessos desta obra'", async () => {
    h.acessos = { acessos: [{ id: "a1", nome: "Acesso Norte", km: null }], principal: null };
    await renderizar();
    expect(screen.getByRole("heading", { name: "Acessos desta obra" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir Acesso Norte" })).toBeInTheDocument();
    expect(screen.queryByText(/Este acesso faz parte/)).toBeNull();
    expect(screen.getByTestId("home-map-first")).toBeInTheDocument();
  });

  it("peça de testemunho danificada ou ausente avisa o gestor, com o caminho; sem aviso ou sem ser gestor, nada", async () => {
    h.avisosRecebimento.mockResolvedValue(2);
    const { unmount } = render(await HomePage({}));
    expect(h.avisosRecebimento).toHaveBeenCalledWith("p1");
    expect(screen.getByRole("link", { name: /2 testemunhos/ })).toHaveAttribute("href", "/sondagens/testemunho/envios");
    unmount();
    h.podeCancelar.mockResolvedValue(false);
    render(await HomePage({}));
    expect(screen.queryByRole("link", { name: /testemunho/ })).toBeNull();
  });

  // DECISÃO-475 item 5: só o gestor decide, então só ele é avisado.
  it("amostra que chegou com problema avisa o gestor, com o caminho; sem ser gestor, nada", async () => {
    h.avisosAmostra.mockResolvedValue(1);
    const { unmount } = render(await HomePage({}));
    expect(h.avisosAmostra).toHaveBeenCalledWith("p1");
    expect(screen.getByRole("link", { name: /1 amostra chegou com problema/ })).toHaveAttribute("href", "/amostras");
    unmount();
    h.podeCancelar.mockResolvedValue(false);
    render(await HomePage({}));
    expect(screen.queryByRole("link", { name: /amostra/ })).toBeNull();
  });

  // DECISÃO-474 item 3: a ficha validada não muda; o gestor é avisado de que a origem mudou.
  it("ficha validada cuja densidade máxima de origem mudou: avisa quem valida, com o caminho de cada ficha", async () => {
    h.gmmMudada.mockResolvedValue([1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `f${n}`, codigo: `PCS-${n}` })));
    const { unmount } = render(await HomePage({}));
    expect(h.gmmMudada).toHaveBeenCalledWith("o1");
    expect(screen.getByRole("status")).toHaveTextContent(/7 fichas validadas/);
    expect(screen.getAllByRole("link", { name: /PCS-/ })).toHaveLength(5);
    expect(screen.getByRole("link", { name: "PCS-1" })).toHaveAttribute("href", "/fichas/f1");
    expect(screen.getByText("e mais 2")).toBeInTheDocument();
    unmount();
    h.gmmMudada.mockClear();
    h.podeValidar.mockResolvedValue(false);
    render(await HomePage({}));
    expect(h.gmmMudada).not.toHaveBeenCalled();
    expect(screen.queryByRole("status")).toBeNull();
  });

  // DECISÃO-481: saldo baixo ou negativo só avisa; quem não gere usina recebe nulo e não vê nada.
  it("conta de ligante com saldo baixo ou divergência avisa o gestor, com o caminho", async () => {
    h.avisoLigante.mockResolvedValue({ saldoBaixo: 2, divergencia: 1 });
    await renderizar();
    expect(screen.getByRole("status")).toHaveTextContent("2 contas de ligante com saldo baixo e 1 com divergência. Ver ligantes");
    expect(screen.getByRole("link", { name: /Ver ligantes/ })).toHaveAttribute("href", "/ligantes");
  });

  it("falha ao ler o saldo dos ligantes: o gestor é avisado", async () => {
    h.avisoLigante.mockResolvedValue("indisponivel");
    await renderizar();
    expect(screen.getByRole("status")).toHaveTextContent("Não foi possível ler o saldo das contas de ligante. Ver ligantes");
  });

  it("obra sem acessos: nem bloco nem aviso", async () => {
    await renderizar();
    expect(screen.queryByRole("heading", { name: "Acessos desta obra" })).toBeNull();
    expect(screen.queryByText(/Este acesso faz parte/)).toBeNull();
  });

  it("obra que é um acesso: mostra o aviso com a principal e o botão de voltar", async () => {
    h.acessos = { acessos: [], principal: { id: "o9", nome: "Obra Principal" } };
    await renderizar();
    expect(screen.getByText("Este acesso faz parte da obra Obra Principal.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Voltar para a obra principal" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Acessos desta obra" })).toBeNull();
  });

  it("T-282 acesso do pacote: aviso do pacote e a lista 'Outros acessos do TH20'", async () => {
    h.acessos = {
      acessos: [],
      principal: null,
      provisoria: true,
      pacote: { rotulo: "Acessos do TH20", codigo: "TH20", irmaos: [{ id: "p1", nome: "Acesso Leste", km: null, provisoria: true }] },
    };
    await renderizar();
    expect(screen.getByText("Este acesso faz parte dos Acessos do TH20. Os lançamentos ficam em cada acesso.")).toBeInTheDocument();
    expect(screen.getAllByText(/Localização provisória/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Localização provisória: pode mudar depois do estudo de tráfego.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Outros acessos do TH20" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir Acesso Leste" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Voltar para a obra principal" })).toBeNull();
  });

  it("T-282 acesso do pacote sozinho e confirmado: aviso sem a linha de provisória e sem lista", async () => {
    h.acessos = { acessos: [], principal: null, provisoria: false, pacote: { rotulo: "Acessos do TH20", codigo: "TH20", irmaos: [] } };
    await renderizar();
    expect(screen.getByText(/Este acesso faz parte dos Acessos do TH20/)).toBeInTheDocument();
    expect(screen.queryByText(/Localização provisória/)).toBeNull();
    expect(screen.queryByRole("heading", { name: /Outros acessos/ })).toBeNull();
  });

  it("T-282 acesso com principal e provisório: aviso de antes mais a linha de provisória", async () => {
    h.acessos = { acessos: [], principal: { id: "o9", nome: "Obra Principal" }, provisoria: true };
    await renderizar();
    expect(screen.getByText("Este acesso faz parte da obra Obra Principal.")).toBeInTheDocument();
    expect(screen.getByText("Localização provisória: pode mudar depois do estudo de tráfego.")).toBeInTheDocument();
  });

  it("T-282 obra principal: a etiqueta 'Localização provisória' aparece só na linha provisória", async () => {
    h.acessos = {
      acessos: [{ id: "a1", nome: "Acesso Norte", km: null, provisoria: true }, { id: "a2", nome: "Acesso Sul", km: null, provisoria: false }],
      principal: null,
      provisoria: false,
    };
    await renderizar();
    expect(screen.getAllByText("Localização provisória")).toHaveLength(1);
  });

  it("campo: sem acesso a relatórios, a página pede os indicadores sem a taxa de NC", async () => {
    h.verRelatorios = false;
    await renderizar();
    expect(h.podeVerRelatorios).toHaveBeenCalledWith("o1");
    expect(h.getHomeKpis).toHaveBeenCalledWith("o1", false);
  });

  // Q-04 (r2): quem abriu fichas/indicadores/NC pelo endereço volta para cá com ?aviso=sem-relatorios.
  it("sem relatórios e vindo de rota bloqueada: mostra o aviso", async () => {
    h.verRelatorios = false;
    await renderizar("sem-relatorios");
    expect(screen.getByRole("status")).toHaveTextContent(TEXTO_AVISO);
  });

  // 2a (campo): o apontador que abre o detalhe do lote pelo endereço volta para cá com ?aviso=sem-acesso-tela.
  it("vindo de tela de campo bloqueada: mostra o aviso 'Seu perfil não tem acesso a esta tela.'", async () => {
    h.verRelatorios = false;
    await renderizar("sem-acesso-tela");
    expect(screen.getByRole("status")).toHaveTextContent("Seu perfil não tem acesso a esta tela.");
    expect(screen.queryByText(TEXTO_AVISO)).toBeNull();
  });

  it("sem o parâmetro: o aviso de tela não aparece", async () => {
    h.verRelatorios = false;
    await renderizar();
    expect(screen.queryByText("Seu perfil não tem acesso a esta tela.")).toBeNull();
  });

  // 2c (campo): o cartão Ensaios (e a consulta que o alimenta) e a legenda "Não conformidade" são de quem vê relatórios.
  it("campo: a cadeia é pedida sem a taxa de NC e o mapa recebe 'não vê relatórios'", async () => {
    h.verRelatorios = false;
    await renderizar();
    expect(h.getHomeCadeia).toHaveBeenCalledWith("o1", false);
    expect(h.verRelatoriosDoMapa).toBe(false);
  });

  it("quem vê relatórios: a cadeia vem completa e o mapa segue como era", async () => {
    await renderizar();
    expect(h.getHomeCadeia).toHaveBeenCalledWith("o1", true);
    expect(h.verRelatoriosDoMapa).toBe(true);
  });

  it("sem o parâmetro: nenhum aviso", async () => {
    h.verRelatorios = false;
    await renderizar();
    expect(screen.queryByText(TEXTO_AVISO)).toBeNull();
  });

  it("quem vê relatórios não recebe o aviso, mesmo com o parâmetro na barra", async () => {
    await renderizar("sem-relatorios");
    expect(screen.queryByText(TEXTO_AVISO)).toBeNull();
  });

  // Q-06 (r2): o atalho "BI" leva a /qualidade (relatório).
  it("sem relatórios: os atalhos de indicadores, NF-e e RAP somem; 'Novo lote' fica", async () => {
    h.verRelatorios = false;
    await renderizar();
    const hrefs = h.atalhos.map((a) => a.href);
    expect(hrefs).toEqual(["/lotes"]);
  });

  it("com relatórios: o atalho 'Ver indicadores' aparece", async () => {
    await renderizar();
    expect(h.atalhos.map((a) => a.href)).toContain("/qualidade");
  });

  // Campo, segunda rodada: `/lotes` barra o apontador; o atalho "Novo lote" leva para lá, então some para ele.
  it("quem a guarda de /lotes barra (apontador): sem atalho para tela que ele não abre", async () => {
    h.verRelatorios = false;
    h.verLotes = false;
    await renderizar();
    expect(h.podeVerLotes).toHaveBeenCalledWith("o1");
    expect(h.atalhos).toEqual([]);
  });

  it("fiscal da usina (sem relatórios, mas abre /lotes): o atalho 'Novo lote' fica", async () => {
    h.verRelatorios = false;
    h.verLotes = true;
    await renderizar();
    expect(h.atalhos.map((a) => a.href)).toContain("/lotes");
  });

  it("campo: o marcador do mapa é pedido sem a taxa de NC", async () => {
    h.verRelatorios = false;
    await renderizar();
    expect(h.getObraNc).toHaveBeenCalledWith("o1", false);
  });

  it("quem vê relatórios: o marcador vem com a taxa", async () => {
    await renderizar();
    expect(h.getObraNc).toHaveBeenCalledWith("o1", true);
  });

  it("quem vê relatórios: os indicadores vêm com a taxa de NC", async () => {
    await renderizar();
    expect(h.getHomeKpis).toHaveBeenCalledWith("o1", true);
  });

  it("sem obra ativa: nada de acessos", async () => {
    h.obraAtiva = null;
    await renderizar();
    expect(screen.getByText("Selecione uma obra para ver o resumo consolidado.")).toBeInTheDocument();
  });
});
