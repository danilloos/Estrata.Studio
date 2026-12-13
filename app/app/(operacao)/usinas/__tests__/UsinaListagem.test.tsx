import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { UsinaListagem } from "../UsinaListagem";
import type { UsinaListRow } from "@/lib/usina/schema";
import type { MapaUsinaEstoque } from "@/lib/mapas/schema";

function buildRow(overrides: Partial<UsinaListRow> = {}): UsinaListRow {
  return {
    id: "usina-1",
    nome: "Usina A",
    codigo: null,
    cnpj: "12345678000199",
    razao_social: null,
    situacao_cadastral: "ATIVA",
    municipio: "Curitiba",
    uf: "PR",
    ativo: true,
    tecnico_responsavel_id: null,
    tecnico_responsavel_nome: null,
    ...overrides,
  };
}

const ESTOQUES: MapaUsinaEstoque[] = [
  { usinaId: "usina-1", nome: "Usina A", latitude: null, longitude: null, saldoLiganteT: 15.5, saldoRapM3: 18.5 },
  { usinaId: "usina-2", nome: "Usina B", latitude: null, longitude: null, saldoLiganteT: -2, saldoRapM3: 0 },
];

vi.mock("@/lib/usina/actions", () => ({ definirCodigoUsinaAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

describe("UsinaListagem — Código e edição (T-250)", () => {
  it("mostra o código; usina sem código mostra '—'", () => {
    render(
      <UsinaListagem
        rows={[buildRow({ codigo: "USI01" }), buildRow({ id: "usina-2", nome: "Usina B", codigo: null })]}
        estoques={ESTOQUES}
      />
    );
    expect(screen.getByTestId("usina-codigo-usina-1")).toHaveTextContent("USI01");
    expect(screen.getByTestId("usina-codigo-usina-2")).toHaveTextContent("—");
  });

  it("sem permissão de gerir: sem controle de código nem aviso", () => {
    render(<UsinaListagem rows={[buildRow()]} estoques={ESTOQUES} />);
    expect(screen.queryByLabelText("Código da usina")).not.toBeInTheDocument();
    expect(screen.queryByText(/Defina o código antes de abrir lotes/)).not.toBeInTheDocument();
  });

  it("com permissão: controle só na usina sem código", () => {
    render(
      <UsinaListagem
        rows={[buildRow({ codigo: "USI01" }), buildRow({ id: "usina-2", nome: "Usina B", codigo: null })]}
        estoques={ESTOQUES}
        podeGerir
      />
    );
    expect(screen.getAllByLabelText("Código da usina")).toHaveLength(1);
    expect(screen.getAllByText(/Defina o código antes de abrir lotes/)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
  });
});

describe("UsinaListagem — coluna Estoques", () => {
  it("mostra saldo de ligante e RAP por usina", () => {
    render(<UsinaListagem rows={[buildRow()]} estoques={ESTOQUES} />);
    expect(screen.getByTestId("usina-estoque-usina-1").textContent).toContain("15,5 t");
    expect(screen.getByTestId("usina-estoque-usina-1").textContent).toContain("18,5 m³");
  });

  it("marca saldo negativo em vermelho", () => {
    render(
      <UsinaListagem
        rows={[buildRow({ id: "usina-2", nome: "Usina B" })]}
        estoques={ESTOQUES}
      />
    );
    const celula = screen.getByTestId("usina-estoque-usina-2");
    expect(celula.textContent).toContain("-2");
    expect(celula.querySelector(".text-status-block-text")).not.toBeNull();
  });

  it("cai para 0 quando usina não tem entry no mapa de estoques", () => {
    render(
      <UsinaListagem
        rows={[buildRow({ id: "usina-3", nome: "Usina C" })]}
        estoques={ESTOQUES}
      />
    );
    expect(screen.getByTestId("usina-estoque-usina-3").textContent).toContain("0 t");
  });
});
