import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TanqueLiganteRow } from "@/lib/tanque_ligante/schema";

vi.mock("../actions", () => ({ desativarTanqueLiganteAction: vi.fn(), definirDensidadeTanqueAction: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { definirDensidadeTanqueAction, desativarTanqueLiganteAction } from "../actions";
import { TanqueListagem } from "../TanqueListagem";

const linha = (tanque_id: string, medicao: TanqueLiganteRow["medicao"]): TanqueLiganteRow => ({
  tanque_id, codigo: tanque_id, ligante_nome: "CAP 50/70", ligante_codigo: "CAP-50-70", capacidade_m3: 50, ativo: true, densidade20: null, medicao,
});

describe("TanqueListagem: última medição", () => {
  it("mostra volume, parte da capacidade e o dia; sem medição e falha dizem coisas diferentes", () => {
    render(<TanqueListagem podeGerir usinaId="u1" rows={[linha("t1", { volumeM3: 25.5, em: "2026-12-20T10:00:00Z" }), linha("t2", null), linha("t3", "indisponivel")]} />);
    expect(screen.getByTestId("tanque-medicao-t1")).toHaveTextContent("25,5 m³ de 50 m³ (51%), em 20/12");
    expect(screen.getByTestId("tanque-medicao-t2")).toHaveTextContent("Sem medição");
    expect(screen.getByTestId("tanque-medicao-t3")).toHaveTextContent("Não disponível");
  });
});

describe("TanqueListagem: falha de leitura", () => {
  it("não diz que não há tanque", () => {
    render(<TanqueListagem podeGerir usinaId="u1" rows={null} />);
    expect(screen.getByRole("status")).toHaveTextContent("Não foi possível ler os tanques. Atualize a página.");
    expect(screen.queryByText("Nenhum tanque cadastrado")).toBeNull();
  });
});

describe("TanqueListagem: densidade a 20 °C", () => {
  it("mostra a densidade ou diz que falta, e grava a nova", async () => {
    vi.mocked(definirDensidadeTanqueAction).mockResolvedValue({ ok: true });
    render(<TanqueListagem podeGerir usinaId="u1" rows={[{ ...linha("t1", null), densidade20: 1010.5 }, { ...linha("t2", null), ativo: false }]} />);
    expect(screen.getByText("1.010,5 kg/m³")).toBeInTheDocument();
    expect(screen.getByText("Não informada")).toBeInTheDocument();
    // Tanque inativo não entra em medição: não há o que editar.
    expect(screen.getAllByRole("button", { name: "Editar densidade" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Editar densidade" }));
    const campo = screen.getByLabelText("Densidade a 20 °C (kg/m³)") as HTMLInputElement;
    expect(campo.value).toBe("1010,5");
    fireEvent.change(campo, { target: { value: "1012" } });
    fireEvent.submit(campo.closest("form")!);
    await waitFor(() => expect(definirDensidadeTanqueAction).toHaveBeenCalledWith("u1", "t1", { densidade20: "1012" }));
  });
});

describe("TanqueListagem: quem gere a usina", () => {
  it("quem não gere lê a lista sem botões", () => {
    render(<TanqueListagem podeGerir={false} usinaId="u1" rows={[linha("t1", null)]} />);
    expect(screen.getByText("Sem medição")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("desativar que falha mostra o motivo", async () => {
    vi.mocked(desativarTanqueLiganteAction).mockResolvedValue({ ok: false, error: "Acesso negado." });
    render(<TanqueListagem podeGerir usinaId="u1" rows={[linha("t1", null)]} />);
    fireEvent.click(screen.getByRole("button", { name: "Desativar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Acesso negado.");
    expect(screen.getByRole("button", { name: "Desativar" })).toBeEnabled();
  });
});
