import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { TipBasic } from "../TipBasic";

describe("TipBasic", () => {
describe("renderização básica", () => {
it("renderiza o label e o ícone '?'", () => {
render(<TipBasic label="GC" text="Grau de Compactação" />);
expect(screen.getByText("GC")).toBeInTheDocument();
expect(screen.getByText("?")).toBeInTheDocument();
});

it("renderiza children quando fornecidos (override do label)", () => {
render(
<TipBasic text="ajuda">
<span>Trigger custom</span>
</TipBasic>
);
expect(screen.getByText("Trigger custom")).toBeInTheDocument();
});

it("não requer label quando children é fornecido", () => {
expect(() =>
render(
<TipBasic text="ajuda">
<em>x</em>
</TipBasic>
)
).not.toThrow();
});
});

describe("movimento (Tailwind 4)", () => {
it("anima a propriedade `translate`, que o translate-y-* do v4 usa", () => {
render(<TipBasic label="GC" text="texto" />);
const tip = screen.getByRole("tooltip", { hidden: true });
expect(tip.className).toMatch(/transition-\[[^\]]*\btranslate\b[^\]]*\]/);
});
});

describe("estado de abertura (hover/focus)", () => {
it("inicia fechado (data-open=false)", () => {
const { container } = render(<TipBasic label="GC" text="texto" />);
const trigger = container.querySelector("[data-tipbasic]") as HTMLElement;
expect(trigger.getAttribute("data-open")).toBe("false");
});

it("abre no mouseenter (data-open=true)", () => {
const { container } = render(<TipBasic label="GC" text="texto" />);
const trigger = container.querySelector("[data-tipbasic]") as HTMLElement;
fireEvent.mouseEnter(trigger);
expect(trigger.getAttribute("data-open")).toBe("true");
});

it("fecha no mouseleave após aberto", () => {
const { container } = render(<TipBasic label="GC" text="texto" />);
const trigger = container.querySelector("[data-tipbasic]") as HTMLElement;
fireEvent.mouseEnter(trigger);
fireEvent.mouseLeave(trigger);
expect(trigger.getAttribute("data-open")).toBe("false");
});

it("abre no focus (acessibilidade teclado)", () => {
const { container } = render(<TipBasic label="GC" text="texto" />);
const trigger = container.querySelector("[data-tipbasic]") as HTMLElement;
fireEvent.focus(trigger);
expect(trigger.getAttribute("data-open")).toBe("true");
});

it("fecha no blur após aberto por focus", () => {
const { container } = render(<TipBasic label="GC" text="texto" />);
const trigger = container.querySelector("[data-tipbasic]") as HTMLElement;
fireEvent.focus(trigger);
fireEvent.blur(trigger);
expect(trigger.getAttribute("data-open")).toBe("false");
});
});

describe("texto do balão", () => {
it("sempre no DOM (toggle é visual via classes, não unmount)", () => {
render(<TipBasic label="GC" text="Grau de Compactação explicação" />);
expect(
screen.getByText("Grau de Compactação explicação")
).toBeInTheDocument();
});

it("tem role=tooltip (a11e)", () => {
const { container } = render(<TipBasic label="GC" text="x" />);
const tip = container.querySelector('[role="tooltip"]');
expect(tip).not.toBeNull();
expect(tip?.textContent).toBe("x");
});

it("classe oculta quando fechado, visível quando aberto", () => {
const { container } = render(<TipBasic label="GC" text="x" />);
const trigger = container.querySelector("[data-tipbasic]") as HTMLElement;
const tip = container.querySelector('[role="tooltip"]') as HTMLElement;

// estado inicial: opacity-0 + invisible
expect(tip.className).toMatch(/opacity-0/);
expect(tip.className).toMatch(/invisible/);

fireEvent.mouseEnter(trigger);
expect(tip.className).toMatch(/opacity-100/);
expect(tip.className).toMatch(/visible/);
expect(tip.className).not.toMatch(/opacity-0/);
});
});

describe("ícone '?' (decorativo)", () => {
it("tem aria-hidden=true", () => {
const { container } = render(<TipBasic label="GC" text="x" />);
const icon = container.querySelector("span[aria-hidden='true']");
expect(icon).not.toBeNull();
expect(icon?.textContent).toBe("?");
});

it("é um círculo 14px (w-3.5 h-3.5 rounded-full)", () => {
const { container } = render(<TipBasic label="GC" text="x" />);
const icon = container.querySelector("span[aria-hidden='true']") as HTMLElement;
expect(icon.className).toMatch(/w-3\.5/);
expect(icon.className).toMatch(/h-3\.5/);
expect(icon.className).toMatch(/rounded-full/);
});

it("usa token lichen (#6B7280 via config)", () => {
const { container } = render(<TipBasic label="GC" text="x" />);
const icon = container.querySelector("span[aria-hidden='true']") as HTMLElement;
// sem cor hardcoded no className — vem de bg-lichen
expect(icon.className).toMatch(/bg-lichen/);
expect(icon.className).toMatch(/text-parchment/);
expect(icon.className).not.toMatch(/bg-#[0-9a-f]/i);
});
});

describe("wrapper (trigger)", () => {
it("tem cursor-help (semântica de ajuda)", () => {
const { container } = render(<TipBasic label="GC" text="x" />);
const trigger = container.querySelector("[data-tipbasic]") as HTMLElement;
expect(trigger.className).toMatch(/cursor-help/);
});

it("tem borda pontilhada inferior cinza-medium", () => {
const { container } = render(<TipBasic label="GC" text="x" />);
const trigger = container.querySelector("[data-tipbasic]") as HTMLElement;
expect(trigger.className).toMatch(/border-b/);
expect(trigger.className).toMatch(/border-dotted/);
expect(trigger.className).toMatch(/border-lichen/);
});

it("é focusable (tabIndex=0)", () => {
const { container } = render(<TipBasic label="GC" text="x" />);
const trigger = container.querySelector("[data-tipbasic]") as HTMLElement;
expect(trigger.tabIndex).toBe(0);
});

it("não usa cor hardcoded (apenas tokens)", () => {
const { container } = render(<TipBasic label="GC" text="x" />);
const all = container.querySelectorAll("[class*='bg-'], [class*='text-']");
all.forEach((el) => {
const cls = el.getAttribute("class") || "";
// permite bg-forest-ink, bg-lichen, text-parchment — proíbe hex inline
expect(cls).not.toMatch(/(bg|text|border)-#[0-9a-fA-F]{3,8}/);
});
});
});

describe("exemplos realistas", () => {
it("GC (default do .dc.html)", () => {
render(
<TipBasic
label="GC"
text="Grau de Compactação — relação entre densidade aferida em campo e densidade de referência de laboratório."
/>
);
expect(screen.getByText("GC")).toBeInTheDocument();
expect(screen.getByText("?")).toBeInTheDocument();
expect(
screen.getByText(/Grau de Compactação — relação/)
).toBeInTheDocument();
});

it("Tipo de ligante (uso em NF-e form)", () => {
render(
<TipBasic
label="Tipo de ligante"
text="Classifica a nota fiscal: CAP tradicional, ligante modificado (polímero) ou outro."
/>
);
expect(screen.getByText("Tipo de ligante")).toBeInTheDocument();
});
});
});

describe("TipBasic — posição dentro do corpo rolável do painel", () => {
  const caixa = (top: number, left: number, w: number, h: number) =>
    ({ top, left, width: w, height: h, right: left + w, bottom: top + h, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

  function montar(triggerTop: number, triggerLeft = 20, comPainel = true) {
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function (this: Element) {
      if (this.hasAttribute("data-tipbasic")) return caixa(triggerTop, triggerLeft, 60, 20);
      if (this.getAttribute("role") === "tooltip") return caixa(0, 0, 240, 60);
      if (this.hasAttribute("data-form-panel-corpo")) return caixa(100, 0, 600, 300);
      return caixa(0, 0, 0, 0);
    };
    const tipo = <TipBasic label="Rodovia" text="ajuda da rodovia" />;
    const { container } = render(comPainel ? <div data-form-panel-corpo>{tipo}</div> : tipo);
    fireEvent.mouseEnter(container.querySelector("[data-tipbasic]")!);
    Element.prototype.getBoundingClientRect = original;
    return container.querySelector('[role="tooltip"]') as HTMLElement;
  }

  it("primeira linha (sem espaço acima do corpo): abre para baixo", () => {
    const tip = montar(110);
    expect(tip.className).toContain("top-[calc(100%+8px)]");
    expect(tip.className).not.toContain("bottom-[calc(100%+8px)]");
  });

  it("linha mais abaixo (cabe acima): continua abrindo para cima", () => {
    const tip = montar(250);
    expect(tip.className).toContain("bottom-[calc(100%+8px)]");
  });

  it("encostado na borda direita do corpo: alinha pela direita", () => {
    const tip = montar(250, 500);
    expect(tip.className).toContain("right-0");
    expect(tip.className).not.toContain("left-0");
  });

  it("sem painel, usa a janela (nada muda em tela alta)", () => {
    const tip = montar(250, 20, false);
    expect(tip.className).toContain("bottom-[calc(100%+8px)]");
    expect(tip.className).toContain("left-0");
  });
});
