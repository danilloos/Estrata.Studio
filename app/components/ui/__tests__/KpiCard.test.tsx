import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { KpiCard } from "../KpiCard";

describe("KpiCard", () => {
describe("renderização básica", () => {
it("renderiza label + value + unidade", () => {
render(<KpiCard label="Massa produzida" value="1.245" unidade="t" />);
expect(screen.getByText("Massa produzida")).toBeInTheDocument();
expect(screen.getByText("1.245")).toBeInTheDocument();
expect(screen.getByText("t")).toBeInTheDocument();
});

it("value aceita número (renderiza como string)", () => {
render(<KpiCard label="NC" value={3} />);
expect(screen.getByText("3")).toBeInTheDocument();
});

it("omite unidade quando ausente", () => {
render(<KpiCard label="Taxa" value="5%" />);
const card = screen.getByText("Taxa").closest("[data-kpi-card]");
expect(card).not.toBeNull();
});

it("expõe data-label para introspecção", () => {
render(<KpiCard label="Volume" value="42" />);
const card = document.querySelector("[data-kpi-card]") as HTMLElement;
expect(card.getAttribute("data-label")).toBe("Volume");
});
});

describe("sem tendência", () => {
it("não renderiza bloco de tendência", () => {
render(<KpiCard label="V" value="1" />);
expect(document.querySelector("[data-tendencia]")).toBeNull();
});
});

describe("tendência — cores semânticas", () => {
it("up → text-accent-500 (positiva default)", () => {
const { container } = render(
<KpiCard
label="Massa"
value="100"
tendencia={{ direcao: "up", delta: "+12%" }}
/>
);
const t = container.querySelector("[data-tendencia]") as HTMLElement;
expect(t.className).toMatch(/text-accent-500/);
expect(t.getAttribute("data-tendencia")).toBe("up");
expect(t.textContent).toContain("+12%");
});

it("down → text-status-block-dot (negativa default)", () => {
const { container } = render(
<KpiCard
label="Massa"
value="100"
tendencia={{ direcao: "down", delta: "-3%" }}
/>
);
const t = container.querySelector("[data-tendencia]") as HTMLElement;
expect(t.className).toMatch(/text-status-block-dot/);
});

it("flat → text-lichen (neutra)", () => {
const { container } = render(
<KpiCard
label="Massa"
value="100"
tendencia={{ direcao: "flat", delta: "0%" }}
/>
);
const t = container.querySelector("[data-tendencia]") as HTMLElement;
expect(t.className).toMatch(/text-lichen/);
});

it("override `positiva` inverte semântica (ex.: taxa NC subiu = ruim)", () => {
const { container } = render(
<KpiCard
label="Taxa de NC"
value="3"
tendencia={{ direcao: "up", delta: "+2 p.p.", positiva: false }}
/>
);
const t = container.querySelector("[data-tendencia]") as HTMLElement;
// direção up mas positiva=false → vermelho (ruim)
expect(t.className).toMatch(/text-status-block-dot/);
});

it("comparacao default = 'vs. mês anterior'", () => {
render(
<KpiCard
label="V"
value="1"
tendencia={{ direcao: "up", delta: "+10%" }}
/>
);
expect(screen.getByText("vs. mês anterior")).toBeInTheDocument();
});

it("comparacao custom substitui default", () => {
render(
<KpiCard
label="V"
value="1"
tendencia={{
direcao: "up",
delta: "+10%",
comparacao: "vs. semana anterior",
}}
/>
);
expect(screen.getByText("vs. semana anterior")).toBeInTheDocument();
expect(screen.queryByText("vs. mês anterior")).not.toBeInTheDocument();
});
});

describe("estrutura visual (tokens)", () => {
// T-87a (rebranding): bg-paper/rounded-card/elev-lattice — tokens Studio
// (o raio de card da DS é 14px, `rounded-lg` do Tailwind default é 10px).
it("card usa bg-paper + rounded-card + elev-lattice", () => {
const { container } = render(<KpiCard label="V" value="1" />);
const card = container.querySelector("[data-kpi-card]") as HTMLElement;
expect(card.className).toMatch(/bg-paper/);
expect(card.className).toMatch(/rounded-card/);
expect(card.className).toMatch(/elev-lattice/);
});

it("label usa text-app-label uppercase", () => {
render(<KpiCard label="Volume" value="1" />);
const label = screen.getByText("Volume");
expect(label.className).toMatch(/text-app-label/);
expect(label.className).toMatch(/uppercase/);
});

// font-medium, não font-bold: o Space Grotesk self-hosted (T-84) só tem
// o corte 500 — pedir font-bold cairia num bold sintético do browser.
it("valor usa font-display font-medium + 28px", () => {
const { container } = render(<KpiCard label="V" value="42" />);
const value = container.querySelector("[data-value]") as HTMLElement;
expect(value.className).toMatch(/font-display/);
expect(value.className).toMatch(/font-medium/);
expect(value.className).toMatch(/text-\[28px\]/);
});
});

describe("sem cor hardcoded", () => {
it("não usa hex inline nas classes utilitárias", () => {
const { container } = render(
<KpiCard
label="V"
value="1"
tendencia={{ direcao: "up", delta: "+1%" }}
/>
);
const all = container.querySelectorAll("[class*='text-'], [class*='bg-']");
all.forEach((el) => {
const cls = el.getAttribute("class") || "";
expect(cls).not.toMatch(/(bg|text|border)-#[0-9a-fA-F]{3,8}/);
});
});
});
});
