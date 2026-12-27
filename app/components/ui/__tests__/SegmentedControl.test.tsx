import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SegmentedControl } from "../SegmentedControl";

describe("SegmentedControl", () => {
describe("renderização básica", () => {
it("renderiza todas as opções", () => {
const opts = [
{ value: "usinagem", label: "Usinagem" },
{ value: "pista", label: "Aplicação em pista" },
];
render(<SegmentedControl options={opts} value="usinagem" onChange={() => {}} />);
expect(screen.getByText("Usinagem")).toBeInTheDocument();
expect(screen.getByText("Aplicação em pista")).toBeInTheDocument();
});

it("marca opção ativa com data-active=true", () => {
const opts = [
{ value: "a", label: "A" },
{ value: "b", label: "B" },
];
const { container } = render(
<SegmentedControl options={opts} value="b" onChange={() => {}} />
);
const a = container.querySelector('[data-segmented-option="a"]') as HTMLElement;
const b = container.querySelector('[data-segmented-option="b"]') as HTMLElement;
expect(a.getAttribute("data-active")).toBe("false");
expect(b.getAttribute("data-active")).toBe("true");
});

it("expõe data-value no container", () => {
const { container } = render(
<SegmentedControl
options={[{ value: "x", label: "X" }]}
value="x"
onChange={() => {}}
/>
);
const root = container.querySelector("[data-segmented-control]") as HTMLElement;
expect(root.getAttribute("data-value")).toBe("x");
});
});

describe("interação", () => {
it("clique em opção inativa chama onChange com o novo valor", () => {
const opts = [
{ value: "a", label: "A" },
{ value: "b", label: "B" },
];
const onChange = vi.fn();
const { container } = render(
<SegmentedControl options={opts} value="a" onChange={onChange} />
);
const b = container.querySelector('[data-segmented-option="b"]') as HTMLElement;
fireEvent.click(b);
expect(onChange).toHaveBeenCalledWith("b");
expect(onChange).toHaveBeenCalledTimes(1);
});

it("clique na opção atual também dispara onChange (caller decide ignorar)", () => {
const opts = [{ value: "a", label: "A" }];
const onChange = vi.fn();
const { container } = render(
<SegmentedControl options={opts} value="a" onChange={onChange} />
);
fireEvent.click(container.querySelector('[data-segmented-option="a"]')!);
expect(onChange).toHaveBeenCalledWith("a");
});

it("opção disabled não dispara onChange", () => {
const opts = [
{ value: "a", label: "A" },
{ value: "b", label: "B", disabled: true },
];
const onChange = vi.fn();
const { container } = render(
<SegmentedControl options={opts} value="a" onChange={onChange} />
);
const b = container.querySelector('[data-segmented-option="b"]') as HTMLElement;
fireEvent.click(b);
expect(onChange).not.toHaveBeenCalled();
});
});

describe("acessibilidade", () => {
it("container tem role=radiogroup + aria-label", () => {
render(
<SegmentedControl
options={[{ value: "a", label: "A" }]}
value="a"
onChange={() => {}}
ariaLabel="Etapa do ensaio"
/>
);
const group = screen.getByRole("radiogroup");
expect(group).not.toBeNull();
expect(group.getAttribute("aria-label")).toBe("Etapa do ensaio");
});

it("cada opção tem role=radio + aria-checked correto", () => {
const opts = [
{ value: "a", label: "A" },
{ value: "b", label: "B" },
];
render(<SegmentedControl options={opts} value="a" onChange={() => {}} />);
const radios = screen.getAllByRole("radio");
expect(radios).toHaveLength(2);
expect(radios[0].getAttribute("aria-checked")).toBe("true");
expect(radios[1].getAttribute("aria-checked")).toBe("false");
});
});

describe("tipagem genérica", () => {
it("aceita valores numéricos", () => {
const opts = [
{ value: 1, label: "Um" },
{ value: 2, label: "Dois" },
];
const onChange = vi.fn();
const { container } = render(
<SegmentedControl options={opts} value={1} onChange={onChange} />
);
fireEvent.click(screen.getByText("Dois"));
expect(onChange).toHaveBeenCalledWith(2);
});
});

describe("teclado", () => {
const opts = [
{ value: "a", label: "A" },
{ value: "b", label: "B", disabled: true },
{ value: "c", label: "C" },
];

it("uma parada de Tab só, na opção escolhida", () => {
render(<SegmentedControl options={opts} value="c" onChange={() => {}} />);
expect(screen.getAllByRole("radio").map((r) => r.tabIndex)).toEqual([-1, -1, 0]);
});

it("setas pulam a desabilitada e dão a volta; Home e End vão às pontas", () => {
const onChange = vi.fn();
render(<SegmentedControl options={opts} value="a" onChange={onChange} />);
const [a, , c] = screen.getAllByRole("radio");
a.focus();
fireEvent.keyDown(a, { key: "ArrowRight" });
expect(c).toHaveFocus();
fireEvent.keyDown(c, { key: "ArrowRight" });
expect(a).toHaveFocus();
fireEvent.keyDown(a, { key: "End" });
fireEvent.keyDown(c, { key: "Home" });
expect(onChange.mock.calls.map(([v]) => v)).toEqual(["c", "a", "c", "a"]);
});
});

describe("estrutura visual (tokens)", () => {
it("container usa bg-parchment (fundo neutro)", () => {
const { container } = render(
<SegmentedControl
options={[{ value: "a", label: "A" }]}
value="a"
onChange={() => {}}
/>
);
const root = container.querySelector("[data-segmented-control]") as HTMLElement;
expect(root.className).toMatch(/bg-parchment/);
});

it("opção ativa usa bg-forest-ink + text-parchment", () => {
const opts = [
{ value: "a", label: "A" },
{ value: "b", label: "B" },
];
const { container } = render(
<SegmentedControl options={opts} value="b" onChange={() => {}} />
);
const b = container.querySelector('[data-segmented-option="b"]') as HTMLElement;
expect(b.className).toMatch(/bg-forest-ink/);
expect(b.className).toMatch(/text-parchment/);
});

it("opção inativa usa text-lichen", () => {
const opts = [
{ value: "a", label: "A" },
{ value: "b", label: "B" },
];
const { container } = render(
<SegmentedControl options={opts} value="b" onChange={() => {}} />
);
const a = container.querySelector('[data-segmented-option="a"]') as HTMLElement;
expect(a.className).toMatch(/text-lichen/);
});
});
});
