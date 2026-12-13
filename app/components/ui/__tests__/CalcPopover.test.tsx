import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { CalcPopover } from "../CalcPopover";
import type { CalcResultado } from "@/lib/domain/types";
import {
teorReal,
toleranciaTeor,
balancoMassaCAP,
produtividade,
} from "@/lib/domain/usinagem";

// Fixture canônica do README (memória de cálculo do teor real).
const TEOR_EXEMPLO: CalcResultado = teorReal({
massaCap: 5_200,
massaTotal: 100_000,
});

const SEM_NORMA: CalcResultado = produtividade({
massaTotal: 100_000,
duracaoHoras: 8,
});

describe("CalcPopover", () => {
describe("renderização do trigger", () => {
it("renderiza o valor e o ícone ƒ", () => {
render(<CalcPopover {...TEOR_EXEMPLO} />);
expect(screen.getByText("5,20%")).toBeInTheDocument();
expect(screen.getByText("ƒ")).toBeInTheDocument();
});

it("inicia fechado (data-open=false, sem card no DOM)", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const root = container.querySelector("[data-calc-popover]") as HTMLElement;
expect(root.getAttribute("data-open")).toBe("false");
// Card não está no DOM quando fechado (render condicional)
expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("trigger é <button> (semântica nativa para teclado)", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const btn = container.querySelector("button[aria-expanded]") as HTMLElement;
expect(btn.tagName).toBe("BUTTON");
});

it("trigger tem aria-haspopup=dialog e aria-controls válido", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const btn = container.querySelector("button[aria-expanded]") as HTMLElement;
expect(btn.getAttribute("aria-haspopup")).toBe("dialog");
const controls = btn.getAttribute("aria-controls");
expect(controls).toBeTruthy();
});
});

describe("abertura/fechamento", () => {
it("clique no trigger abre o card (data-open=true)", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
const root = container.querySelector("[data-calc-popover]") as HTMLElement;
expect(root.getAttribute("data-open")).toBe("true");
expect(container.querySelector('[role="dialog"]')).not.toBeNull();
});

it("segundo clique no trigger fecha o card (toggle)", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
fireEvent.click(trigger);
const root = container.querySelector("[data-calc-popover]") as HTMLElement;
expect(root.getAttribute("data-open")).toBe("false");
expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("clique no botão '×' fecha o card", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
const closeBtn = screen.getByLabelText("Fechar memória de cálculo");
fireEvent.click(closeBtn);
expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("clique no overlay (click-away) fecha o card", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
// overlay é o <span> fixed com cursor-default
const overlay = container.querySelector("span.fixed.inset-0") as HTMLElement;
expect(overlay).not.toBeNull();
fireEvent.click(overlay);
expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("Escape fecha o card (a11y extra)", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
expect(container.querySelector('[role="dialog"]')).not.toBeNull();
// Dispara Escape na janela
fireEvent.keyDown(window, { key: "Escape" });
expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("aria-expanded reflete o estado", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
expect(trigger.getAttribute("aria-expanded")).toBe("false");
fireEvent.click(trigger);
expect(trigger.getAttribute("aria-expanded")).toBe("true");
});
});

describe("conteúdo do card", () => {
function openAndGet(container: HTMLElement) {
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
return container.querySelector('[role="dialog"]') as HTMLElement;
}

it("título 'MEMÓRIA DE CÁLCULO' aparece em uppercase", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const card = openAndGet(container);
// text-transform via classe tracking + uppercase — busca pelo texto
expect(card.textContent).toMatch(/Memória de cálculo/i);
});

it("fórmula é renderizada", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const card = openAndGet(container);
expect(card.textContent).toContain(
"Teor real = (Massa CAP ÷ Massa total) × 100"
);
});

it("variáveis são listadas com label + value", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const card = openAndGet(container);
expect(card.textContent).toContain("Massa CAP");
expect(card.textContent).toContain("5.200 kg");
expect(card.textContent).toContain("Massa total");
expect(card.textContent).toContain("100.000 kg");
});

it("badge de norma aparece quando `norm` está presente", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const card = openAndGet(container);
expect(card.textContent).toContain("Dosagem do CBUQ");
expect(card.textContent).toContain("Norma técnica de referência");
});

it("badge de norma é omitida quando `norm` ausente", () => {
const { container } = render(<CalcPopover {...SEM_NORMA} />);
const card = openAndGet(container);
expect(card.textContent).not.toContain("Norma técnica de referência");
// Não deve haver badge brand-cool
expect(card.textContent).not.toMatch(/PAV-\d+/);
});
});

describe("integração com motor de regras (T-14)", () => {
it("consume CalcResultado de teorReal() direto, sem adaptação", () => {
const r = teorReal({ massaCap: 5_200, massaTotal: 100_000 });
// spread direto — props do componente == tipo do motor
const { container } = render(<CalcPopover {...r} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
const card = container.querySelector('[role="dialog"]') as HTMLElement;
// `value` ("5,20%") vai no trigger (visível sem abrir o card);
// fórmula + vars + norma vão no card.
expect(container.textContent).toContain("5,20%");
expect(card.textContent).toContain("Massa CAP");
expect(card.textContent).toContain("5.200 kg");
expect(card.textContent).toContain("Dosagem do CBUQ");
});

it("DecisaoRegra de toleranciaTeor() — usa .calc para o popover", () => {
const d = toleranciaTeor({ teorProjeto: 5.0, teorAferido: 5.5 });
expect(d.status).toBe("bloqueado");
const { container } = render(<CalcPopover {...d.calc} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
const card = container.querySelector('[role="dialog"]') as HTMLElement;
// `value` do calc é o delta em p.p. (trigger)
expect(container.textContent).toContain("0,50 p.p.");
// vars do card incluem teores e tolerância; norma da tolerância do teor
expect(card.textContent).toContain("Teor aferido");
expect(card.textContent).toContain("5,50%");
expect(card.textContent).toContain("Tolerância do teor de ligante");
});

it("balancoMassaCAP sem massaCapInformada omitte a var opcional", () => {
const r = balancoMassaCAP({ massaTotal: 100_000, teorProjeto: 5.0 });
const { container } = render(<CalcPopover {...r} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
const card = container.querySelector('[role="dialog"]') as HTMLElement;
// value (massa CAP esperada) vai no trigger
expect(container.textContent).toContain("5.000 kg");
// card lista teor + massa total, mas não "Massa CAP informada"
expect(card.textContent).not.toContain("Massa CAP informada");
});

it("produtividade sem `norm` — popover omitte badge", () => {
const r = produtividade({ massaTotal: 100_000, duracaoHoras: 8 });
const { container } = render(<CalcPopover {...r} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
const card = container.querySelector('[role="dialog"]') as HTMLElement;
// value no trigger
expect(container.textContent).toContain("12,50 t/h");
// card não tem badge de norma (produtividade não tem `norm`)
expect(card.textContent).not.toContain("Norma técnica");
});
});

describe("estrutura visual (classes do handoff)", () => {
it("trigger tem borda inferior tracejada verde (border-accent-500)", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
expect(trigger.className).toMatch(/border-b/);
expect(trigger.className).toMatch(/border-dashed/);
expect(trigger.className).toMatch(/border-accent-500/);
});

it("badge ƒ do trigger usa bg-hover-card-alt + text-accent-700", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
const ƒ = trigger.querySelector("span[aria-hidden='true']") as HTMLElement;
expect(ƒ.className).toMatch(/bg-hover-card-alt/);
expect(ƒ.className).toMatch(/text-accent-700/);
expect(ƒ.textContent).toBe("ƒ");
});

// T-87a (rebranding): bg-paper + elev-lattice (pilha 4% + anel 1px) — não
// mais bg-white + sombra rgba ad-hoc.
it("card usa bg-paper + elev-lattice", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
const card = container.querySelector('[role="dialog"]') as HTMLElement;
expect(card.className).toMatch(/bg-paper/);
expect(card.className).toMatch(/elev-lattice/);
});

it("fórmula usa font-mono (família monoespaço)", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
// formula é a div com bg-parchment + font-mono
const formulaEl = container.querySelector(".bg-parchment.font-mono") as HTMLElement;
expect(formulaEl).not.toBeNull();
expect(formulaEl.textContent).toContain("Teor real");
});

it("não usa cor hardcoded (apenas tokens)", () => {
const { container } = render(<CalcPopover {...TEOR_EXEMPLO} />);
const trigger = container.querySelector("button[aria-expanded]") as HTMLElement;
fireEvent.click(trigger);
const all = container.querySelectorAll("[class*='bg-'], [class*='text-'], [class*='border-']");
all.forEach((el) => {
const cls = el.getAttribute("class") || "";
// proíbe hex inline nas classes utilitárias
expect(cls).not.toMatch(/(bg|text|border)-#[0-9a-fA-F]{3,8}/);
});
});
});
});
