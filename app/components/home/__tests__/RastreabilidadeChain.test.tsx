import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { RastreabilidadeChain } from "../RastreabilidadeChain";
import type { HomeCadeiaEtapa as ChainStep } from "@/lib/home/schema";

const CHAIN_STEPS_MOCK: ChainStep[] = [
  { icon: "NF", label: "NF-e Ligante", sub: "8 ativas", bg: "var(--chart-forest)", hasArrow: true },
  { icon: "PD", label: "Dosagem", sub: "4 projetos", bg: "var(--chart-teal)", hasArrow: true },
  { icon: "US", label: "Usinagem", sub: "24 lotes/mês", bg: "var(--chart-olive)", hasArrow: true },
  { icon: "AP", label: "Aplicação", sub: "6,4 km executados", bg: "var(--chart-iris)", hasArrow: true },
  { icon: "EN", label: "Ensaios", sub: "97,9% conforme", bg: "var(--chart-cyan)", hasArrow: false },
];

describe("RastreabilidadeChain", () => {
  it("renderiza 5 passos da cadeia", () => {
    render(<RastreabilidadeChain steps={CHAIN_STEPS_MOCK} />);
    expect(screen.getByText("NF-e Ligante")).toBeInTheDocument();
    expect(screen.getByText("Dosagem")).toBeInTheDocument();
    expect(screen.getByText("Usinagem")).toBeInTheDocument();
    expect(screen.getByText("Aplicação")).toBeInTheDocument();
    expect(screen.getByText("Ensaios")).toBeInTheDocument();
  });

  it("cada passo mostra ícone + sub", () => {
    const { container } = render(
      <RastreabilidadeChain steps={CHAIN_STEPS_MOCK} />
    );
    // Ícones (NF, PD, US, AP, EN) — 5 instâncias
    const icons = container.querySelectorAll("[data-chain-icon]");
    expect(icons).toHaveLength(5);
    expect(icons[0].textContent).toBe("NF");
    expect(icons[4].textContent).toBe("EN");
    // Sub-texto
    expect(screen.getByText("8 ativas")).toBeInTheDocument();
    expect(screen.getByText("97,9% conforme")).toBeInTheDocument();
  });

  it("badge tem background color set via style", () => {
    const { container } = render(
      <RastreabilidadeChain steps={CHAIN_STEPS_MOCK} />
    );
    const nf = container.querySelector('[data-chain-step="NF"] [data-chain-icon]');
    // jsdom converte hex → rgb; só checamos que há background-color não-vazio
    expect(nf?.getAttribute("style") ?? "").toMatch(/background-color:\s*rgb\(/);
    const en = container.querySelector('[data-chain-step="EN"] [data-chain-icon]');
    expect(en?.getAttribute("style") ?? "").toMatch(/background-color:\s*rgb\(/);
  });

  it("último passo (Ensaios) não tem seta", () => {
    const { container } = render(
      <RastreabilidadeChain steps={CHAIN_STEPS_MOCK} />
    );
    const en = container.querySelector('[data-chain-step="EN"]');
    expect(en?.querySelector("[data-chain-arrow]")).toBeNull();
  });

  it("passos intermediários têm seta tracejada", () => {
    const { container } = render(
      <RastreabilidadeChain steps={CHAIN_STEPS_MOCK} />
    );
    const nf = container.querySelector('[data-chain-step="NF"]');
    const arrow = nf?.querySelector("[data-chain-arrow]");
    expect(arrow).not.toBeNull();
    // Gradient lime repetido — jsdom converte #72D516 → rgb(114, 213, 22)
    expect(arrow?.getAttribute("style") ?? "").toMatch(
      /repeating-linear-gradient/
    );
  });

  it("aria-label na section", () => {
    render(<RastreabilidadeChain steps={CHAIN_STEPS_MOCK} />);
    expect(screen.getByRole("region")).toHaveAttribute(
      "aria-label",
      "Cadeia de rastreabilidade"
    );
  });

  it("passo isolado sem hasArrow renderiza sem seta", () => {
    const single: ChainStep[] = [
      { icon: "XX", label: "Único", sub: "1 item", bg: "var(--chart-forest)", hasArrow: false },
    ];
    const { container } = render(<RastreabilidadeChain steps={single} />);
    expect(container.querySelector("[data-chain-arrow]")).toBeNull();
  });
});
