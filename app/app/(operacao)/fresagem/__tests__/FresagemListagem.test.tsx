import { describe, it, expect, vi } from "vitest";

// T-49: a listagem pagina pela URL via `usePatchSearchParams` (que por
// dentro usa useRouter + usePathname + useSearchParams). Mockar o hook, e
// não o `next/navigation` inteiro, mantém o teste focado no contrato.
const patchSearchParams = vi.fn();
vi.mock("@/lib/hooks/usePatchSearchParams", () => ({
  usePatchSearchParams: () => patchSearchParams,
}));
import { render, screen } from "@testing-library/react";
import { FresagemListagem } from "../FresagemListagem";
import type { FresagemRow } from "@/lib/fresagem/schema";

function buildRow(overrides: Partial<FresagemRow> = {}): FresagemRow {
  return {
    id: "f-1",
    data: "2026-08-21",
    hora: "14:30:00",
    rodovia: "BR-116",
    km_inicial: 100,
    km_final: 105,
    empreiteira_nome: "Empreiteira X",
    equipamento_codigo: "EQ-001",
    destino_nome: "Pátio Norte",
    medida: "volume_cortado",
    quantidade: 50,
    massa: { massa_t: 120, densidade: 2.4, origem: "campo" },
    cancelado_em: null,
    largura_m: 3.5,
    placa_caminhao: "ABC1234",
    criado_em: "2026-08-21T00:00:00Z",
    ...overrides,
  };
}

describe("FresagemListagem", () => {
  it("mostra empty state quando não há fresagens", () => {
    render(<FresagemListagem rows={[]} />);
    expect(screen.getByText(/Nenhuma fresagem registrada ainda/)).toBeInTheDocument();
  });

  it("renderiza linha com empresa, equipamento, destino e placa", () => {
    render(<FresagemListagem rows={[buildRow()]} />);
    expect(screen.getByText("Empreiteira X")).toBeInTheDocument();
    expect(screen.getByText("EQ-001")).toBeInTheDocument();
    expect(screen.getByText("Pátio Norte")).toBeInTheDocument();
    expect(screen.getByText("50 m³ cortados")).toBeInTheDocument();
    expect(screen.getByText("120,0 t")).not.toHaveTextContent("estimada");
    expect(screen.getByText("ABC1234")).toBeInTheDocument();
  });

  it("link de detalhe aponta pra /fresagem/[id]", () => {
    render(<FresagemListagem rows={[buildRow()]} />);
    expect(screen.getByTestId("fresagem-link-f-1")).toHaveAttribute("href", "/fresagem/f-1");
  });

  // T-49 — a metade de UI da paginação. As queries provam o `.range()`;
  // isto prova que o usuário tem como chegar na página 2.
  it("T-49: mostra paginação quando o total passa do tamanho da página", () => {
    render(<FresagemListagem rows={[buildRow()]} page={1} total={120} />);

    const paginacao = document.querySelector("[data-pagination]");
    expect(paginacao).not.toBeNull();
    // 120 itens / 50 por página = 3 páginas.
    expect(paginacao?.textContent).toMatch(/1 \/ 3/);
  });

  it("T-49: não polui a tela com paginação quando tudo cabe numa página", () => {
    render(<FresagemListagem rows={[buildRow()]} page={1} total={1} />);

    expect(document.querySelector("[data-pagination]")).toBeNull();
  });

  it("T-49: o contador do cabeçalho usa o total, não o tamanho da página", () => {
    // Bug sutil que só apareceria na página 2: `rows.length` seria 50.
    render(<FresagemListagem rows={[buildRow()]} page={2} total={120} />);

    expect(screen.getByText(/\(120 registros\)/)).toBeInTheDocument();
  });
});
