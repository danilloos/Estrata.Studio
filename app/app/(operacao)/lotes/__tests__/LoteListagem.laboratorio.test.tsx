import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { LoteListagem } from "../LoteListagem";
import type { LoteListRow } from "@/lib/lote/schema";

/**
 * 2b (campo): na lista de lotes, o fiscal da usina vê a situação do laboratório de cada lote ("Aprovado",
 * "Reprovado" ou "Aguardando laboratório"), com o mesmo componente da tela de detalhe. Quem vê relatórios
 * não recebe a coluna: a lista segue como era.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/lotes",
  useSearchParams: () => new URLSearchParams(""),
}));

const linha = (id: string, ticket: string): LoteListRow => ({
  id,
  ticket,
  data_usinagem: "2026-11-03",
  quantidade_usinada_t: 80,
  status: "liberado",
  dosagem_id: "d1",
  dosagem_numero: "PD-001",
  tipo_ligante: "CAP 50/70",
  teor_ligante_alvo: 5,
  teor_ligante_aferido: 5.1,
  teor_rap_aferido: null,
  nfe_id: null,
  nfe_numero: null,
  pilha_id: null,
  pilha_nome: null,
  observacao: null,
  criado_em: "2026-11-03T10:00:00Z",
});
const ROWS = [linha("l1", "T-1"), linha("l2", "T-2"), linha("l3", "T-3")];

describe("LoteListagem: situação do laboratório (fiscal da usina)", () => {
  it("cada linha mostra a palavra da situação do próprio lote", () => {
    render(
      <LoteListagem
        rows={ROWS}
        page={1}
        total={3}
        filtro="todos"
        situacoesLaboratorio={{ l1: "aprovado", l2: "reprovado", l3: "aguardando" }}
      />
    );
    expect(screen.getByRole("columnheader", { name: "Laboratório" })).toBeInTheDocument();
    const t1 = screen.getByText("T-1").closest("tr")!;
    const t2 = screen.getByText("T-2").closest("tr")!;
    const t3 = screen.getByText("T-3").closest("tr")!;
    expect(within(t1).getByText("Aprovado")).toBeInTheDocument();
    expect(within(t2).getByText("Reprovado")).toBeInTheDocument();
    expect(within(t3).getByText("Aguardando laboratório")).toBeInTheDocument();
  });

  it("lote sem entrada no mapa mostra 'Aguardando laboratório' (nunca em branco)", () => {
    render(<LoteListagem rows={[linha("l9", "T-9")]} page={1} total={1} filtro="todos" situacoesLaboratorio={{}} />);
    expect(screen.getByText("Aguardando laboratório")).toBeInTheDocument();
  });

  it("quem vê relatórios (sem o mapa): a lista não ganha a coluna", () => {
    render(<LoteListagem rows={ROWS} page={1} total={3} filtro="todos" />);
    expect(screen.queryByRole("columnheader", { name: "Laboratório" })).toBeNull();
    expect(screen.queryByText("Aguardando laboratório")).toBeNull();
    expect(screen.queryByText("Aprovado")).toBeNull();
  });
});
