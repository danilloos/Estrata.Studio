import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { salvarObraAction } from "@/lib/admin/obra/actions";
import { ObraFormPanel } from "../[id]/ObraFormPanel";
import type { ObraRow } from "@/lib/admin/schema";

const refreshMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: refreshMock }) }));

const restaurarMock = vi.fn();
vi.mock("@/lib/admin/obra/actions", () => ({
  salvarObraAction: vi.fn(),
  restaurarNomeAutomaticoAction: (...a: unknown[]) => restaurarMock(...a),
}));

vi.mock("@/components/mapas/MapsLinkInput", () => ({ MapsLinkInput: () => null }));

const OBRA_ID = "44444444-4444-4444-4444-444444444444";

function obra(over: Partial<ObraRow> = {}): ObraRow {
  return {
    id: OBRA_ID,
    nome: "Duplicação km 10–20",
    codigo: null,
    status: "ativo",
    projeto_id: "p1",
    projeto_nome: "Rota",
    criado_em: "2026-11-01",
    latitude: null,
    longitude: null,
    lote_concessao_id: null,
    lote_codigo: null,
    nome_automatico: false,
    tem_faixa: true,
    ...over,
  };
}

function renderForm(o: ObraRow) {
  render(<ObraFormPanel obra={o} projetos={[{ id: "p1", nome: "Rota" }]} lotes={[]} />);
}

beforeEach(() => vi.clearAllMocks());

describe("T-208 ObraFormPanel — nome automático", () => {
  it("obra com nome automático mostra a dica e não oferece o botão", () => {
    renderForm(obra({ nome_automatico: true }));
    expect(screen.getByText(/Nome gerado automaticamente pela malha/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Voltar ao nome automático" })).not.toBeInTheDocument();
  });

  it("obra com nome manual e sem faixa não oferece o botão", () => {
    renderForm(obra({ tem_faixa: false }));
    expect(screen.queryByRole("button", { name: "Voltar ao nome automático" })).not.toBeInTheDocument();
  });

  it("nome manual com faixa: o botão chama a action da obra e atualiza a página", async () => {
    restaurarMock.mockResolvedValue({ ok: true });
    renderForm(obra());
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao nome automático" }));
    await vi.waitFor(() => expect(refreshMock).toHaveBeenCalled());
    expect(restaurarMock).toHaveBeenCalledWith(OBRA_ID);
  });

  it("erro da action (malha sem zona/TH/município) aparece no formulário", async () => {
    restaurarMock.mockResolvedValue({ ok: false, error: "A malha não tem zona, TH nem município no trecho desta obra." });
    renderForm(obra());
    fireEvent.click(screen.getByRole("button", { name: "Voltar ao nome automático" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A malha não tem zona, TH nem município");
    expect(refreshMock).not.toHaveBeenCalled();
  });
});

// Espelha a expressão de `key` de admin/obras/[id]/page.tsx: sem ela o useState(obra.nome)
// seguraria o nome antigo depois que router.refresh() traz o nome automático.
function PaginaEspelho({ o }: { o: ObraRow }) {
  return (
    <ObraFormPanel
      key={`${o.id}:${o.nome}:${o.nome_automatico}`}
      obra={o}
      projetos={[{ id: "p1", nome: "Rota" }]}
      lotes={[]}
    />
  );
}

describe("T-208 ObraFormPanel — nome atualizado por fora", () => {
  it("depois de voltar ao nome automático, salvar outro campo envia o nome novo, não o manual antigo", async () => {
    vi.mocked(salvarObraAction).mockResolvedValue({ ok: true });
    const { rerender } = render(<PaginaEspelho o={obra({ nome: "nome manual antigo" })} />);
    // o refresh traz a obra já com o nome gerado
    rerender(<PaginaEspelho o={obra({ nome: "Z05 · TH20 · Tucano", nome_automatico: true })} />);

    fireEvent.change(screen.getByLabelText("Código"), { target: { value: "OBR-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));

    await vi.waitFor(() => expect(salvarObraAction).toHaveBeenCalled());
    expect(vi.mocked(salvarObraAction).mock.calls[0][1]).toMatchObject({
      nome: "Z05 · TH20 · Tucano",
      codigo: "OBR-1",
    });
  });
});
