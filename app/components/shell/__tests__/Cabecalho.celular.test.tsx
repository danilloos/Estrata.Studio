import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

/**
 * Cabeçalho a 360 px (defeitos da rodada de navegador r14): a 360 px os blocos do cabeçalho passavam da largura
 * (cliente sobre a busca; "Voltar para <cliente>" fora da tela; menu da obra 6 px além da borda). Jsdom não calcula
 * largura; os testes travam a ESTRUTURA que a garante (classes) e a conta de larguras está em
 * `FOTOS-E-ACERTOS.md`. Em telas largas (sm para cima) nada some.
 */
vi.mock("@/lib/platform/actions", () => ({ trocarClienteAction: vi.fn(async () => ({ ok: true })) }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/home",
}));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn(async () => ({ ok: true as const })) }));

import { ClienteSwitcher } from "../ClienteSwitcher";
import { ContextSwitcher, type ConcessaoGrupo } from "../ContextSwitcher";

const LONGO = "Concessionaria Alfa de Rodovias do Planalto Central Reunidas";
const base = {
  origem: { id: "o", nome: "VDC Engenharia" },
  ativo: { id: "c", nome: LONGO },
  assumindo: true,
  clientes: [
    { id: "c", nome: LONGO },
    { id: "o", nome: "VDC Engenharia" },
  ],
};
const tem = (el: Element, ...cls: string[]) => cls.forEach((c) => expect(el.className).toContain(c));

describe("ClienteSwitcher a 360 px", () => {
  beforeEach(() => vi.clearAllMocks());

  it("o botão do cliente é compacto abaixo de sm (alvo 44 x 44) e mostra o nome inteiro de sm para cima", () => {
    const { container } = render(<ClienteSwitcher {...base} assumindo={false} />);
    const botao = screen.getByRole("button", { name: `Cliente: ${LONGO}` });
    tem(botao, "min-h-11", "min-w-11");
    expect(botao.getAttribute("title")).toBe(`Cliente: ${LONGO}`);
    const longo = within(botao).getByText(`Cliente: ${LONGO}`);
    expect(longo.className).toContain("hidden");
    expect(longo.className).toContain("sm:inline");
    const curto = container.querySelector("[data-cliente-curto]") as HTMLElement;
    expect(curto.className).toContain("sm:hidden");
    expect(curto.textContent?.trim()).toBe("CO");
    tem(container.firstChild as HTMLElement, "min-w-11", "sm:min-w-[3.5rem]");
  });

  it("assumindo: a faixa 'Você está operando…' e 'Voltar para…' só aparecem inline de sm para cima", () => {
    render(<ClienteSwitcher {...base} />);
    const aviso = screen.getByText(`Você está operando no cliente ${LONGO}`);
    expect(aviso.parentElement!.className).toContain("hidden");
    expect(aviso.parentElement!.className).toContain("sm:flex");
  });

  it("assumindo, abaixo de sm o botão do cliente fica em destaque e o menu leva o aviso e o 'Voltar' (alvo 44 px, texto acessível completo)", () => {
    render(<ClienteSwitcher {...base} />);
    const botao = screen.getByRole("button", { name: `Cliente: ${LONGO}` });
    expect(botao.className).toContain("border-saffron");
    fireEvent.click(botao);
    const menu = screen.getByRole("menu");
    const bloco = menu.querySelector("[data-voltar-celular]") as HTMLElement;
    expect(bloco.className).toContain("sm:hidden");
    const voltar = within(bloco).getByRole("button", { name: "Voltar para VDC Engenharia" });
    tem(voltar, "min-h-11");
    expect(within(bloco).getByText(`Você está operando no cliente ${LONGO}`)).toBeInTheDocument();
  });

  it("sem assumir não há bloco 'Voltar' no menu", () => {
    render(<ClienteSwitcher {...base} assumindo={false} />);
    fireEvent.click(screen.getByRole("button", { name: /Cliente:/ }));
    expect(screen.getByRole("menu").querySelector("[data-voltar-celular]")).toBeNull();
  });
});

describe("ContextSwitcher a 360 px", () => {
  const ativa: ConcessaoGrupo[] = [
    {
      projetoId: "p-1",
      projetoNome: "Concessão A",
      ativa: true,
      obras: [{ id: "o-1", nome: "Obra de recuperacao estrutural do pavimento da rodovia longa", codigo: "O1", ativa: true }],
    },
  ];

  it("a raiz encolhe mais abaixo de sm (min-w-16) e mantém a largura útil de sm para cima", () => {
    const { container } = render(<ContextSwitcher concessoes={ativa} logoUrl={null} tenantNome="Cliente" />);
    tem(container.querySelector("[data-context-switcher]")!, "min-w-16", "sm:min-w-[5.5rem]", "shrink");
  });

  it("o menu das obras é fixo com 8 px de margem abaixo de sm (não passa da borda) e 300 px de sm para cima", () => {
    render(<ContextSwitcher concessoes={ativa} logoUrl={null} tenantNome="Cliente" />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const menu = screen.getByRole("menu", { name: "Trocar concessão ou obra" });
    tem(menu, "fixed", "inset-x-2", "top-14", "sm:absolute", "sm:inset-x-auto", "sm:left-0", "sm:top-full", "sm:w-[300px]");
    expect(menu.className).not.toMatch(/(^|\s)w-\[300px\]/);
  });

  it("o menu 'Escolher obra no mapa' (sem obra) segue a mesma regra", () => {
    const sem: ConcessaoGrupo[] = [{ ...ativa[0], ativa: false, obras: [{ ...ativa[0].obras[0], ativa: false }] }];
    const { container } = render(<ContextSwitcher concessoes={sem} logoUrl={null} tenantNome="Cliente" />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    tem(container.querySelector("[data-switcher-menu]")!, "fixed", "inset-x-2", "sm:absolute", "sm:w-[260px]");
  });
});
