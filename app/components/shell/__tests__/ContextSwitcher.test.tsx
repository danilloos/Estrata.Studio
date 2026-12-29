import { describe, it, expect, vi } from "vitest";
import { act, render, screen, fireEvent } from "@testing-library/react";

vi.mock("next/navigation", () => ({ usePathname: () => "/sondagens/s1" }));
vi.mock("@/lib/obra/actions", () => ({ setActiveObraIdAction: vi.fn(async () => ({ ok: true as const })) }));

import { setActiveObraIdAction } from "@/lib/obra/actions";
import { ContextSwitcher, type ConcessaoGrupo } from "../ContextSwitcher";

const SEM_OBRA: ConcessaoGrupo[] = [
  {
    projetoId: "p-1",
    projetoNome: "Concessão A",
    ativa: false,
    obras: [{ id: "o-1", nome: "Obra 1", codigo: "O1", ativa: false }],
  },
];

describe("ContextSwitcher sem obra escolhida (T-281 J2)", () => {
  it("mostra 'Nenhuma obra escolhida' no botão", () => {
    render(<ContextSwitcher concessoes={SEM_OBRA} logoUrl={null} tenantNome="Cliente" />);
    expect(screen.getByText("Nenhuma obra escolhida", { selector: "[data-switcher-obra]" })).toBeInTheDocument();
  });

  it("o menu oferece só 'Escolher obra no mapa', que leva a /obras", () => {
    render(<ContextSwitcher concessoes={SEM_OBRA} logoUrl={null} tenantNome="Cliente" />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const link = screen.getByRole("link", { name: "Escolher obra no mapa" });
    expect(link).toHaveAttribute("href", "/obras");
    expect(screen.queryByRole("menuitem")).toBeNull();
  });

  it("sem nenhuma obra acessível o menu também oferece o caminho para /obras", () => {
    render(<ContextSwitcher concessoes={[]} logoUrl={null} tenantNome="Cliente" />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByRole("link", { name: "Escolher obra no mapa" })).toHaveAttribute("href", "/obras");
  });

  it("com obra ativa nada muda: lista as obras e mantém 'Ver obras no mapa'", () => {
    const ativa: ConcessaoGrupo[] = [{ ...SEM_OBRA[0], ativa: true, obras: [{ ...SEM_OBRA[0].obras[0], ativa: true }] }];
    render(<ContextSwitcher concessoes={ativa} logoUrl={null} tenantNome="Cliente" />);
    expect(screen.getByText("Obra 1", { selector: "[data-switcher-obra]" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByRole("menuitem", { name: /Obra 1/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver obras no mapa" })).toBeInTheDocument();
  });
});

describe("ContextSwitcher — obra de nome longo a 390 px", () => {
  const LONGA = "Obra de recuperacao estrutural do pavimento da rodovia longa trecho norte lote tres";
  const ativa: ConcessaoGrupo[] = [
    { ...SEM_OBRA[0], ativa: true, obras: [{ id: "o-9", nome: LONGA, codigo: "O9", ativa: true }] },
  ];

  it("encolhe com reticências, guarda largura mínima útil e alvo de 44 px", () => {
    const { container } = render(<ContextSwitcher concessoes={ativa} logoUrl={null} tenantNome="Cliente" />);
    const raiz = container.querySelector("[data-context-switcher]") as HTMLElement;
    expect(raiz.className).toContain("min-w-[5.5rem]");
    expect(raiz.className).toContain("shrink");
    const botao = container.querySelector("[data-context-switcher-button]") as HTMLElement;
    expect(botao.className).toContain("min-h-11");
    const obra = container.querySelector("[data-switcher-obra]") as HTMLElement;
    expect(obra.className).toContain("truncate");
    expect(obra.className).toContain("max-w-[min(160px,100%)]");
    expect(obra.getAttribute("title")).toBe(LONGA);
  });
});

describe("ContextSwitcher — espera da troca de obra", () => {
  const DUAS: ConcessaoGrupo[] = [
    {
      ...SEM_OBRA[0],
      ativa: true,
      obras: [
        { id: "o-1", nome: "Obra 1", codigo: "O1", ativa: true },
        { id: "o-2", nome: "Obra 2", codigo: "O2", ativa: false },
      ],
    },
  ];

  it("mostra 'Abrindo a obra' enquanto troca e some se a troca é recusada", async () => {
    let responder!: (r: { ok: false; error: string }) => void;
    vi.mocked(setActiveObraIdAction).mockReturnValueOnce(new Promise((r) => (responder = r)));
    render(<ContextSwitcher concessoes={DUAS} logoUrl={null} tenantNome="Cliente" />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Obra 2/ }));
    expect(screen.getByRole("status")).toHaveTextContent("Abrindo a obra");
    await act(async () => responder({ ok: false, error: "Sem acesso à obra." }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Sem acesso à obra.")).toBeInTheDocument();
  });

  it("depois da troca na mesma tela o menu fecha e volta a aceitar escolha", async () => {
    const { rerender } = render(<ContextSwitcher concessoes={DUAS} logoUrl={null} tenantNome="Cliente" />);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    await act(async () => fireEvent.click(screen.getByRole("menuitem", { name: /Obra 2/ })));
    const trocadas = [{ ...DUAS[0], obras: DUAS[0].obras.map((o) => ({ ...o, ativa: !o.ativa })) }];
    rerender(<ContextSwitcher concessoes={trocadas} logoUrl={null} tenantNome="Cliente" />);
    expect(screen.queryByRole("menuitem")).toBeNull();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByRole("menuitem", { name: /Obra 1/ })).toBeEnabled();
  });
});
