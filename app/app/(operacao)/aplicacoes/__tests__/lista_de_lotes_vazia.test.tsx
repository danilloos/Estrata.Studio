import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AplicacaoFormPanel } from "../AplicacaoFormPanel";
import { AplicacaoCampoWizard } from "../../campo/AplicacaoCampoWizard";
import { AJUDA_SEM_LOTE } from "@/lib/trecho/aplicacao/schema";

/**
 * Lista de lotes vazia no formulário de aplicação (e no assistente do celular): em vez do vazio mudo, um texto de ajuda
 * que explica a regra (só lote desta obra já usinado; lote aberto na usina sem obra não entra). A regra da lista NÃO
 * mudou; a opção "— Sem lote vinculado —" continua. Com lotes, nenhum texto de ajuda.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../actions", () => ({ createAplicacaoAction: vi.fn() }));
vi.mock("../../aplicacoes/actions", () => ({ createAplicacaoAction: vi.fn() }));
vi.mock("@/lib/offline/submit", () => ({ isOffline: () => false, isNetworkError: () => false, enqueueOfflineOp: vi.fn() }));
vi.mock("@/lib/offline/queue", () => ({ buildAplicacaoOp: vi.fn() }));
vi.mock("maplibre-gl", () => ({
  default: { Map: vi.fn(() => ({ addSource: vi.fn(), addLayer: vi.fn(), getSource: vi.fn(), on: vi.fn(), remove: vi.fn() })) },
}));

const LOTES = [{ id: "550e8400-e29b-41d4-a716-446655440000", ticket: "L-2026-001", data_usinagem: "2026-07-15" }];
const FRASE =
  "Nenhum lote disponível: só aparecem lotes desta obra já usinados (fora de rascunho). Lote aberto na usina e ainda sem obra não entra aqui; registre sem vínculo ou peça ao gestor para ligar o lote.";

describe("texto de ajuda da lista de lotes vazia", () => {
  it("a frase é a proposta ao dono", () => {
    expect(AJUDA_SEM_LOTE).toBe(FRASE);
  });

  it("formulário de aplicação, sem lotes: mostra a ajuda e mantém 'Sem lote vinculado'", () => {
    render(<AplicacaoFormPanel lotes={[]} usinas={[]} defaultOpen />);
    expect(screen.getByTestId("aplicacao-lote-ajuda")).toHaveTextContent(FRASE);
    const select = screen.getByTestId("aplicacao-lote_id") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["— Sem lote vinculado —"]);
  });

  it("formulário de aplicação, com lotes: sem texto de ajuda", () => {
    render(<AplicacaoFormPanel lotes={LOTES} usinas={[]} defaultOpen />);
    expect(screen.queryByTestId("aplicacao-lote-ajuda")).toBeNull();
    const select = screen.getByTestId("aplicacao-lote_id") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["— Sem lote vinculado —", "L-2026-001"]);
  });

  async function irAoPassoDoLote() {
    fireEvent.change(screen.getByTestId("trecho-rodovia"), { target: { value: "BR-116" } });
    fireEvent.change(screen.getByTestId("trecho-km_inicial"), { target: { value: "100" } });
    fireEvent.change(screen.getByTestId("trecho-km_final"), { target: { value: "100.5" } });
    fireEvent.change(screen.getByTestId("trecho-latitude"), { target: { value: "-23.5" } });
    fireEvent.change(screen.getByTestId("trecho-longitude"), { target: { value: "-46.6" } });
    fireEvent.click(screen.getByTestId("wizard-avancar"));
    await waitFor(() => expect(screen.getByTestId("wizard-lote_id")).toBeInTheDocument());
  }

  it("assistente do celular, sem lotes: mostra a ajuda e mantém 'Sem lote vinculado'", async () => {
    render(<AplicacaoCampoWizard lotes={[]} usinas={[]} periodos={[]} />);
    await irAoPassoDoLote();
    expect(screen.getByTestId("wizard-lote-ajuda")).toHaveTextContent(FRASE);
    const select = screen.getByTestId("wizard-lote_id") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["— Sem lote vinculado —"]);
  });

  it("assistente do celular, com lotes: sem texto de ajuda", async () => {
    render(<AplicacaoCampoWizard lotes={LOTES} usinas={[]} periodos={[]} />);
    await irAoPassoDoLote();
    expect(screen.queryByTestId("wizard-lote-ajuda")).toBeNull();
  });
});
