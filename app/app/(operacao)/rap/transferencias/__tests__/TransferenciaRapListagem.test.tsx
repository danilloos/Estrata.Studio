import { describe, it, expect, vi } from "vitest";

// T-49: a listagem pagina pela URL via `usePatchSearchParams` (que por
// dentro usa useRouter + usePathname + useSearchParams). Mockar o hook, e
// não o `next/navigation` inteiro, mantém o teste focado no contrato.
const patchSearchParams = vi.fn();
vi.mock("@/lib/hooks/usePatchSearchParams", () => ({
  usePatchSearchParams: () => patchSearchParams,
}));
import { render, screen } from "@testing-library/react";
import { TransferenciaRapListagem } from "../TransferenciaRapListagem";
import type { TransferenciaRapRow } from "@/lib/transferencia_rap/schema";

function buildRow(overrides: Partial<TransferenciaRapRow> = {}): TransferenciaRapRow {
  return {
    id: "t-1",
    data: "2026-08-30",
    hora: "10:00:00",
    pilha_origem_nome: "Pátio Norte",
    usina_destino_nome: "Usina Central",
    volume_m3: 12,
    placa_caminhao: "ABC1234",
    observacao: null,
    criado_em: "2026-08-30T00:00:00Z",
    ...overrides,
  };
}

describe("TransferenciaRapListagem", () => {
  it("mostra empty state quando não há transferências", () => {
    render(<TransferenciaRapListagem rows={[]} />);
    expect(screen.getByText(/Nenhuma transferência registrada ainda/)).toBeInTheDocument();
  });

  it("renderiza linha com pilha de origem, usina de destino, volume e placa", () => {
    render(<TransferenciaRapListagem rows={[buildRow()]} />);
    expect(screen.getByText("Pátio Norte")).toBeInTheDocument();
    expect(screen.getByText("Usina Central")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("ABC1234")).toBeInTheDocument();
  });

  it("mostra hora truncada pra HH:MM", () => {
    render(<TransferenciaRapListagem rows={[buildRow({ hora: "14:30:00" })]} />);
    expect(screen.getByText("14:30")).toBeInTheDocument();
  });

  it("mostra travessão quando hora é null", () => {
    render(<TransferenciaRapListagem rows={[buildRow({ hora: null })]} />);
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });
});
