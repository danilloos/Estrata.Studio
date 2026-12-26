import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DataTable, type DataTableColumn } from "../DataTable";

interface NFeRow {
id: string;
numero: string;
fornecedor: string;
volume: number;
}

const ROWS: NFeRow[] = [
{ id: "1", numero: "NF-001", fornecedor: "Petrobras", volume: 1000 },
{ id: "2", numero: "NF-002", fornecedor: "Braskem", volume: 500 },
];

const COLS: DataTableColumn<NFeRow>[] = [
{ key: "numero", header: "NF-e", accessor: (r) => r.numero },
{ key: "fornecedor", header: "Fornecedor", accessor: (r) => r.fornecedor },
{
key: "volume",
header: "Volume (L)",
align: "right",
accessor: (r) => r.volume.toLocaleString("pt-BR"),
},
];

describe("DataTable", () => {
describe("renderização básica", () => {
it("renderiza headers uppercase", () => {
render(<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />);
expect(screen.getByText("NF-e")).toBeInTheDocument();
expect(screen.getByText("Fornecedor")).toBeInTheDocument();
expect(screen.getByText("Volume (L)")).toBeInTheDocument();
});

it("renderiza cells via accessor", () => {
render(<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />);
expect(screen.getByText("NF-001")).toBeInTheDocument();
expect(screen.getByText("NF-002")).toBeInTheDocument();
expect(screen.getByText("Petrobras")).toBeInTheDocument();
expect(screen.getByText("1.000")).toBeInTheDocument(); // pt-BR
});

it("renderiza cells via render (override de accessor)", () => {
const cols: DataTableColumn<NFeRow>[] = [
{
key: "numero",
header: "NF",
render: (r) => <strong aria-label="num-strong">{r.numero}</strong>,
},
];
render(<DataTable columns={cols} rows={ROWS} rowKey={(r) => r.id} />);
const strongs = screen.getAllByLabelText("num-strong");
expect(strongs).toHaveLength(2);
expect(strongs[0].tagName).toBe("STRONG");
expect(strongs[0].textContent).toBe("NF-001");
});
});

describe("estado vazio", () => {
it("mostra emptyMessage quando rows=[]", () => {
render(
<DataTable
columns={COLS}
rows={[]}
rowKey={(r) => r.id}
emptyMessage="Nenhuma NF-e cadastrada."
/>
);
expect(screen.getByText("Nenhuma NF-e cadastrada.")).toBeInTheDocument();
});

it("cell vazia ocupa todas as colunas (colSpan correto)", () => {
render(<DataTable columns={COLS} rows={[]} rowKey={(r) => r.id} />);
const empty = document.querySelector("[data-empty]") as HTMLTableCellElement;
expect(empty).not.toBeNull();
// 3 colunas + 0 (sem onRowClick → sem seta) = colSpan 3
expect(empty.colSpan).toBe(3);
});

it("colSpan inclui coluna de seta quando onRowClick está presente", () => {
render(
<DataTable
columns={COLS}
rows={[]}
rowKey={(r) => r.id}
onRowClick={() => {}}
/>
);
const empty = document.querySelector("[data-empty]") as HTMLTableCellElement;
expect(empty.colSpan).toBe(4); // 3 + 1 seta
});
});

describe("sem onRowClick (somente leitura)", () => {
it("linhas NÃO têm role=button nem tabIndex", () => {
const { container } = render(
<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />
);
const tr = container.querySelectorAll("tbody tr")[0] as HTMLElement;
expect(tr.getAttribute("role")).toBeNull();
expect(tr.tabIndex).toBe(-1); // default
});

it("não renderiza coluna de seta", () => {
const { container } = render(
<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />
);
const theadThs = container.querySelectorAll("thead th");
expect(theadThs).toHaveLength(3); // sem seta
});
});

describe("com onRowClick (linhas clicáveis)", () => {
it("linhas têm role=button + tabIndex=0", () => {
const { container } = render(
<DataTable
columns={COLS}
rows={ROWS}
rowKey={(r) => r.id}
onRowClick={() => {}}
/>
);
const tr = container.querySelectorAll("tbody tr")[0] as HTMLElement;
expect(tr.getAttribute("role")).toBe("button");
expect(tr.tabIndex).toBe(0);
});

it("renderiza coluna de seta (ícone)", () => {
const { container } = render(
<DataTable
columns={COLS}
rows={ROWS}
rowKey={(r) => r.id}
onRowClick={() => {}}
/>
);
// última célula de cada linha tem o ›
const arrows = container.querySelectorAll("tbody td:last-child");
expect(arrows.length).toBe(2);
expect(arrows[0].querySelector("svg")).not.toBeNull(); // seta desenhada (SetaIcon), decorativa
expect(arrows[0]).toHaveAttribute("aria-hidden", "true");
});

it("clique na linha dispara onRowClick", () => {
const onRowClick = vi.fn();
const { container } = render(
<DataTable
columns={COLS}
rows={ROWS}
rowKey={(r) => r.id}
onRowClick={onRowClick}
/>
);
const tr = container.querySelectorAll("tbody tr")[0] as HTMLElement;
fireEvent.click(tr);
expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
});

it("Enter dispara onRowClick (navegação por teclado)", () => {
const onRowClick = vi.fn();
const { container } = render(
<DataTable
columns={COLS}
rows={ROWS}
rowKey={(r) => r.id}
onRowClick={onRowClick}
/>
);
const tr = container.querySelectorAll("tbody tr")[0] as HTMLElement;
fireEvent.keyDown(tr, { key: "Enter" });
expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
});

it("Space dispara onRowClick", () => {
const onRowClick = vi.fn();
const { container } = render(
<DataTable
columns={COLS}
rows={ROWS}
rowKey={(r) => r.id}
onRowClick={onRowClick}
/>
);
const tr = container.querySelectorAll("tbody tr")[0] as HTMLElement;
fireEvent.keyDown(tr, { key: " " });
expect(onRowClick).toHaveBeenCalledWith(ROWS[0]);
});

it("teclas irrelevantes (ex.: Tab) não disparam", () => {
const onRowClick = vi.fn();
const { container } = render(
<DataTable
columns={COLS}
rows={ROWS}
rowKey={(r) => r.id}
onRowClick={onRowClick}
/>
);
const tr = container.querySelectorAll("tbody tr")[0] as HTMLElement;
fireEvent.keyDown(tr, { key: "Tab" });
expect(onRowClick).not.toHaveBeenCalled();
});
});

describe("alinhamento de colunas", () => {
it("coluna align=right adiciona text-right", () => {
const cols: DataTableColumn<NFeRow>[] = [
{
key: "volume",
header: "Vol",
align: "right",
accessor: (r) => r.volume,
},
];
const { container } = render(
<DataTable columns={cols} rows={ROWS} rowKey={(r) => r.id} />
);
const th = container.querySelector("thead th") as HTMLElement;
const td = container.querySelector("tbody td") as HTMLElement;
expect(th.className).toMatch(/text-right/);
expect(td.className).toMatch(/text-right/);
});
});

describe("estrutura visual (tokens)", () => {
// T-87a (rebranding): bg-paper + data-border (borda real 1px, "a linha é
// informação") + rounded-card — não mais bg-white/border-subtle/rounded-lg.
it("container usa bg-paper + data-border + rounded-card", () => {
const { container } = render(
<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />
);
const root = container.querySelector("[data-data-table]") as HTMLElement;
expect(root.className).toMatch(/bg-paper/);
expect(root.className).toMatch(/data-border/);
expect(root.className).toMatch(/rounded-card/);
});

it("linha clicável tem classe hover:bg-hover-row", () => {
const { container } = render(
<DataTable
columns={COLS}
rows={ROWS}
rowKey={(r) => r.id}
onRowClick={() => {}}
/>
);
const tr = container.querySelectorAll("tbody tr")[0] as HTMLElement;
expect(tr.className).toMatch(/hover:bg-hover-row/);
});

// T-87a: cabeçalho Forest Ink com texto parchment (DS §Listagem densa),
// não mais bg-input-bg/text-lichen.
it("header usa fundo bg-cabecalho com texto text-forest-ink em negrito", () => {
const { container } = render(
<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />
);
const tr = container.querySelector("thead tr") as HTMLElement;
expect(tr.className).toMatch(/bg-cabecalho/);
const th = container.querySelector("thead th") as HTMLElement;
expect(th.className).toMatch(/text-forest-ink/);
expect(th.className).toMatch(/font-bold/);
});
});
});
