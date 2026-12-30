import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ acao: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/home" }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: (...a: unknown[]) => h.acao(...a) }));

import { ContextSwitcher, type ConcessaoGrupo, type TrechoSwitcher } from "../ContextSwitcher";

const CONCESSOES: ConcessaoGrupo[] = [
  {
    projetoId: "p1",
    projetoNome: "Concessão A",
    ativa: true,
    obras: [
      { id: "o1", nome: "Obra 1", codigo: "O1", ativa: true, km: "BR-116/BA km 10,00–12,00" },
      { id: "o2", nome: "Obra 2", codigo: "O2", ativa: false },
      { id: "o3", nome: "Obra 3", codigo: "O3", ativa: false },
    ],
  },
];

const TRECHO: TrechoSwitcher = {
  codigo: "TH20",
  href: "/obras?concessao=p1&lote=l1&th=th1",
  obras: [
    {
      id: "o1", nome: "Obra 1", km: "BR-116/BA km 10,00–12,00", ativa: true,
      acessos: [{ id: "a1", nome: "Acesso Norte", km: "km 0,50–0,90", ativa: false, provisoria: false }],
    },
    { id: "o2", nome: "Obra 2", km: null, ativa: false, acessos: [] },
  ],
};

function abrir(trecho?: TrechoSwitcher, concessoes = CONCESSOES) {
  render(<ContextSwitcher concessoes={concessoes} trecho={trecho} logoUrl={null} tenantNome="Cliente" />);
  fireEvent.click(screen.getByRole("button", { expanded: false }));
}

beforeEach(() => h.acao.mockReset().mockResolvedValue({ ok: true }));

describe("ContextSwitcher com trecho homogêneo (T-281 G)", () => {
  it("primeira seção: 'Obras do mesmo trecho homogêneo (TH20)' com as irmãs; a ativa tem o ✓", () => {
    abrir(TRECHO);
    const secao = screen.getByRole("group", { name: "Obras do mesmo trecho homogêneo (TH20)" });
    // marca de ativa = ícone de conferido (svg aria-hidden), só no item ativo
    expect(within(secao).getByRole("menuitem", { name: /Obra 1/ }).querySelector("svg")).not.toBeNull();
    expect(within(secao).getByRole("menuitem", { name: /Obra 2/ }).querySelector("svg")).toBeNull();
    // a seção vem antes da lista por concessão
    const menu = document.querySelector("[data-switcher-menu]")!;
    expect(menu.firstElementChild).toBe(secao);
  });

  it("acesso ligado à principal com localização provisória mostra o rótulo (T-282 N3)", () => {
    const t: TrechoSwitcher = {
      ...TRECHO,
      obras: [{ ...TRECHO.obras[0], acessos: [{ ...TRECHO.obras[0].acessos[0], provisoria: true }] }, TRECHO.obras[1]],
    };
    abrir(t);
    expect(screen.getByRole("menuitem", { name: /Acesso Norte/ })).toHaveTextContent("Acesso · km 0,50–0,90 · localização provisória");
  });

  it("acesso aninhado sob a principal, com 'Acesso · km …'", () => {
    abrir(TRECHO);
    const item = screen.getByRole("menuitem", { name: /Acesso Norte/ });
    expect(item).toHaveTextContent("Acesso · km 0,50–0,90");
    expect(item.closest("li")?.parentElement?.closest("li")).toBe(
      screen.getByRole("menuitem", { name: /^Obra 1/ }).closest("li")
    );
  });

  it("clicar numa irmã troca a obra com a action existente, mantendo a rota atual", () => {
    abrir(TRECHO);
    const secao = screen.getByRole("group", { name: /Obras do mesmo trecho/ });
    fireEvent.click(within(secao).getByRole("menuitem", { name: /Obra 2/ }));
    expect(h.acao).toHaveBeenCalledWith("o2", "/home");
  });

  it("clicar no acesso troca para o acesso", () => {
    abrir(TRECHO);
    fireEvent.click(screen.getByRole("menuitem", { name: /Acesso Norte/ }));
    expect(h.acao).toHaveBeenCalledWith("a1", "/home");
  });

  it("'Ver outros trechos no mapa' leva ao nível do TH", () => {
    abrir(TRECHO);
    expect(screen.getByRole("link", { name: "Ver outros trechos no mapa" })).toHaveAttribute(
      "href", "/obras?concessao=p1&lote=l1&th=th1"
    );
  });

  it("'Todas as obras' começa recolhida e abre com a lista por concessão, sem acessos", () => {
    const comAcesso: ConcessaoGrupo[] = [
      { ...CONCESSOES[0], obras: [...CONCESSOES[0].obras, { id: "a1", nome: "Acesso Norte", codigo: null, ativa: false, acesso: true }] },
    ];
    abrir(TRECHO, comAcesso);
    const toggle = screen.getByRole("button", { name: /Todas as obras/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Concessão A", { selector: "[data-switcher-grupo] div" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Obra 3/ })).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("menuitem", { name: /Obra 3/ })).toBeInTheDocument();
    // o acesso aparece só aninhado na seção do TH, nunca na lista geral
    expect(screen.getAllByRole("menuitem", { name: /Acesso Norte/ })).toHaveLength(1);
  });

  it("os itens são botões alcançáveis por Tab (não há tabindex negativo) e o toggle responde ao teclado", () => {
    abrir(TRECHO);
    const itens = screen.getAllByRole("menuitem");
    for (const i of itens) expect(i).not.toHaveAttribute("tabindex", "-1");
    const toggle = screen.getByRole("button", { name: /Todas as obras/ });
    expect(toggle.tagName).toBe("BUTTON");
    expect(toggle).toHaveAttribute("aria-controls");
  });

  it("alvos de toque de pelo menos 44 px nas linhas do menu", () => {
    abrir(TRECHO);
    for (const i of screen.getAllByRole("menuitem")) expect(i.className).toContain("min-h-[44px]");
    expect(screen.getByRole("link", { name: "Ver outros trechos no mapa" }).className).toContain("min-h-[44px]");
  });

  // T-282: o rótulo "Acesso sem obra principal" não existe mais; acesso sem principal e sem trecho
  // é obra própria na lista geral, marcado "Acesso".
  it("acesso avulso (sem principal e sem trecho): obra própria na lista geral, com a etiqueta 'Acesso'", () => {
    const conc: ConcessaoGrupo[] = [
      { ...CONCESSOES[0], obras: [...CONCESSOES[0].obras, { id: "orf", nome: "Acesso avulso", codigo: null, ativa: false, acessoAvulso: true }] },
    ];
    abrir(TRECHO, conc);
    fireEvent.click(screen.getByRole("button", { name: /Todas as obras/ }));
    const item = screen.getByRole("menuitem", { name: /Acesso avulso/ });
    expect(item).toHaveTextContent("Acesso");
    expect(item).not.toHaveTextContent("sem obra principal");
  });

  describe("pacote de acessos do trecho (T-282)", () => {
    const PACOTE: TrechoSwitcher = {
      ...TRECHO,
      pacote: {
        rotulo: "Acessos do TH20",
        href: "/obras?concessao=p1&lote=l1&th=th1&pacote=1",
        acessos: [
          { id: "p1", nome: "Acesso Leste", km: "km 0,50–0,90", ativa: false, provisoria: true },
          { id: "p2", nome: "Acesso Oeste", km: "km 3,00–3,20", ativa: true, provisoria: false },
          { id: "p3", nome: "Acesso Sem Km", km: null, ativa: false, provisoria: true },
        ],
      },
    };

    it("grupo 'Acessos do TH20' depois das obras do trecho, com a segunda linha de cada acesso", () => {
      abrir(PACOTE);
      const obras = screen.getByRole("group", { name: /Obras do mesmo trecho/ });
      const grupo = screen.getByRole("group", { name: "Acessos do TH20" });
      expect(obras.compareDocumentPosition(grupo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(grupo).getByRole("menuitem", { name: /Acesso Leste/ })).toHaveTextContent("Acesso · km 0,50–0,90 · localização provisória");
      expect(within(grupo).getByRole("menuitem", { name: /Acesso Oeste/ })).toHaveTextContent("Acesso · km 3,00–3,20");
      expect(within(grupo).getByRole("menuitem", { name: /Acesso Oeste/ })).not.toHaveTextContent("provisória");
      expect(within(grupo).getByRole("menuitem", { name: /Acesso Sem Km/ })).toHaveTextContent("Acesso · localização provisória");
    });

    it("o acesso ativo tem o ✓; clicar em outro troca para ele", () => {
      abrir(PACOTE);
      const grupo = screen.getByRole("group", { name: "Acessos do TH20" });
      expect(within(grupo).getByRole("menuitem", { name: /Acesso Oeste/ }).querySelector("svg")).not.toBeNull();
      expect(within(grupo).getByRole("menuitem", { name: /Acesso Leste/ }).querySelector("svg")).toBeNull();
      fireEvent.click(within(grupo).getByRole("menuitem", { name: /Acesso Leste/ }));
      expect(h.acao).toHaveBeenCalledWith("p1", "/home");
    });

    it("link para o nível do pacote no mapa", () => {
      abrir(PACOTE);
      expect(screen.getByRole("link", { name: "Ver os acessos no mapa" })).toHaveAttribute("href", "/obras?concessao=p1&lote=l1&th=th1&pacote=1");
    });

    it("'Todas as obras' continua sem os acessos do pacote, exceto o ativo", () => {
      const conc: ConcessaoGrupo[] = [
        { ...CONCESSOES[0], obras: [...CONCESSOES[0].obras, { id: "p2", nome: "Acesso Oeste", codigo: null, ativa: false, acesso: true }, { id: "p1", nome: "Acesso Leste", codigo: null, ativa: false, acesso: true }] },
      ];
      abrir(PACOTE, conc);
      fireEvent.click(screen.getByRole("button", { name: /Todas as obras/ }));
      const todas = document.getElementById(screen.getByRole("button", { name: /Todas as obras/ }).getAttribute("aria-controls")!)!;
      expect(within(todas).queryByRole("menuitem", { name: /Acesso/ })).toBeNull();
    });

    it("sem pacote: grupo ausente", () => {
      abrir(TRECHO);
      expect(screen.queryByRole("group", { name: /Acessos do/ })).toBeNull();
    });
  });

  describe("teclado (T-282)", () => {
    it("ao abrir, o foco vai para o primeiro item", () => {
      abrir(TRECHO);
      expect(screen.getAllByRole("menuitem")[0]).toHaveFocus();
    });

    it("Esc fecha o menu e devolve o foco ao botão", () => {
      abrir(TRECHO);
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      expect(screen.queryByRole("menu")).toBeNull();
      expect(screen.getByRole("button", { expanded: false })).toHaveFocus();
    });

    it("seta para baixo e para cima movem entre os itens; End vai ao último", () => {
      abrir(TRECHO);
      const itens = screen.getAllByRole("menuitem");
      fireEvent.keyDown(itens[0], { key: "ArrowDown" });
      expect(itens[1]).toHaveFocus();
      fireEvent.keyDown(itens[1], { key: "ArrowUp" });
      expect(itens[0]).toHaveFocus();
      fireEvent.keyDown(itens[0], { key: "End" });
      expect(itens[itens.length - 1]).toHaveFocus();
    });

    it("menu sem obra escolhida também fecha com Esc", () => {
      const conc: ConcessaoGrupo[] = [{ ...CONCESSOES[0], ativa: false, obras: CONCESSOES[0].obras.map((o) => ({ ...o, ativa: false })) }];
      render(<ContextSwitcher concessoes={conc} logoUrl={null} tenantNome="Cliente" />);
      fireEvent.click(screen.getByRole("button", { expanded: false }));
      expect(screen.getByRole("link", { name: "Escolher obra no mapa" })).toBeInTheDocument();
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(screen.queryByRole("link", { name: "Escolher obra no mapa" })).toBeNull();
    });
  });

  it("sem trecho o menu é o de antes: lista por concessão aberta e 'Ver obras no mapa'", () => {
    abrir(undefined);
    expect(screen.getByRole("menuitem", { name: /Obra 3/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver obras no mapa" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /trecho homogêneo/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Todas as obras/ })).toBeNull();
  });

  it("com trecho, o botão mostra a obra ativa mesmo quando ela é um acesso", () => {
    const t: TrechoSwitcher = { ...TRECHO, obras: [{ ...TRECHO.obras[0], ativa: false, acessos: [{ ...TRECHO.obras[0].acessos[0], ativa: true }] }, TRECHO.obras[1]] };
    const conc: ConcessaoGrupo[] = [
      { ...CONCESSOES[0], obras: [{ id: "o1", nome: "Obra 1", codigo: null, ativa: false }, { id: "a1", nome: "Acesso Norte", codigo: null, ativa: true, acesso: true }] },
    ];
    render(<ContextSwitcher concessoes={conc} trecho={t} logoUrl={null} tenantNome="Cliente" />);
    expect(screen.getByText("Acesso Norte", { selector: "[data-switcher-obra]" })).toBeInTheDocument();
  });
});
