import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { TanqueLiganteRow } from "@/lib/tanque_ligante/schema";

vi.mock("../actions", () => ({ desativarTanqueLiganteAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/hooks/usePodeEscrever", () => ({ usePodeEscrever: () => true }));

import { TanqueListagem } from "../TanqueListagem";

const linha = (tanque_id: string, medicao: TanqueLiganteRow["medicao"]): TanqueLiganteRow => ({
  tanque_id, codigo: tanque_id, ligante_nome: "CAP 50/70", ligante_codigo: "CAP-50-70", capacidade_m3: 50, ativo: true, medicao,
});

describe("TanqueListagem: última medição", () => {
  it("mostra volume, parte da capacidade e o dia; sem medição e falha dizem coisas diferentes", () => {
    render(<TanqueListagem usinaId="u1" rows={[linha("t1", { volumeM3: 25.5, em: "2026-12-20T10:00:00Z" }), linha("t2", null), linha("t3", "indisponivel")]} />);
    expect(screen.getByTestId("tanque-medicao-t1")).toHaveTextContent("25,5 m³ de 50 m³ (51%), em 20/12");
    expect(screen.getByTestId("tanque-medicao-t2")).toHaveTextContent("Sem medição");
    expect(screen.getByTestId("tanque-medicao-t3")).toHaveTextContent("Não disponível");
  });
});
