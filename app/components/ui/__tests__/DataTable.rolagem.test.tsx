import { describe, it, expect, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DataTable, type DataTableColumn } from "../DataTable";

interface Row {
  id: string;
  a: string;
  b: string;
}
const COLS: DataTableColumn<Row>[] = [
  { key: "a", header: "Coluna A", accessor: (r) => r.a },
  { key: "b", header: "Coluna B", accessor: (r) => r.b },
];
const ROWS: Row[] = [{ id: "1", a: "x", b: "y" }];

/** jsdom não calcula layout: o teste informa as medidas da área que rola. */
function medidas(scrollWidth: number, clientWidth: number) {
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, get: () => scrollWidth });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => clientWidth });
}

afterEach(() => {
  // @ts-expect-error remove o override de instância de protótipo feito em `medidas`
  delete HTMLElement.prototype.scrollWidth;
  // @ts-expect-error idem
  delete HTMLElement.prototype.clientWidth;
});

describe("DataTable: aviso de rolagem lateral", () => {
  it("a área que rola é uma região acessível por teclado, com nome", () => {
    render(<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />);
    const regiao = screen.getByRole("region", { name: /rolagem lateral/i });
    expect(regiao).toHaveAttribute("tabindex", "0");
    expect(regiao.className).toContain("overflow-x-auto");
    expect(regiao.querySelector("table")).not.toBeNull();
  });

  it("o nome da região pode ser trocado por tela", () => {
    render(<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} ariaLabel="Lista de usuários" />);
    expect(screen.getByRole("region", { name: "Lista de usuários" })).toBeInTheDocument();
  });

  it("tabela que cabe na largura: nenhum sinal", () => {
    medidas(300, 300);
    render(<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />);
    expect(screen.queryByTestId("tabela-mais-direita")).toBeNull();
    expect(screen.queryByTestId("tabela-mais-esquerda")).toBeNull();
  });

  it("tabela mais larga que a tela: sinal só à direita no começo", () => {
    medidas(600, 300);
    render(<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />);
    const sinal = screen.getByTestId("tabela-mais-direita");
    expect(sinal).toHaveAttribute("aria-hidden", "true");
    expect(sinal.className).toContain("pointer-events-none");
    expect(screen.queryByTestId("tabela-mais-esquerda")).toBeNull();
  });

  it("ao rolar: aparece o sinal da esquerda e, no fim, some o da direita", () => {
    medidas(600, 300);
    render(<DataTable columns={COLS} rows={ROWS} rowKey={(r) => r.id} />);
    const regiao = screen.getByRole("region", { name: /rolagem lateral/i });
    regiao.scrollLeft = 100;
    fireEvent.scroll(regiao);
    expect(screen.getByTestId("tabela-mais-esquerda")).toBeInTheDocument();
    expect(screen.getByTestId("tabela-mais-direita")).toBeInTheDocument();
    regiao.scrollLeft = 300;
    fireEvent.scroll(regiao);
    expect(screen.getByTestId("tabela-mais-esquerda")).toBeInTheDocument();
    expect(screen.queryByTestId("tabela-mais-direita")).toBeNull();
  });
});
