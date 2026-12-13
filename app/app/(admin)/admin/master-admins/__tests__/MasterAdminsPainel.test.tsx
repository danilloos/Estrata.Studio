import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

const concederMock = vi.fn();
const revogarMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("@/lib/platform/master", () => ({
  concederMasterAction: (...a: unknown[]) => concederMock(...a),
  revogarMasterAction: (...a: unknown[]) => revogarMock(...a),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: refreshMock, push: vi.fn() }) }));

import { MasterAdminsPainel } from "../MasterAdminsPainel";

const linhas = [
  { id: "eu", nome: "Ana", email: "ana@vdc.test", criadoEm: "2026-08-19T19:04:18Z" },
  { id: "outro", nome: "Bruno", email: "bruno@vdc.test", criadoEm: "2026-11-01T10:00:00Z" },
];
const elegiveis = [{ id: "c", nome: "Carla", email: "carla@vdc.test" }];

function montar(over: Partial<Parameters<typeof MasterAdminsPainel>[0]> = {}) {
  return render(
    <MasterAdminsPainel linhas={linhas} elegiveis={elegiveis} euId="eu" origemNome="VDC Engenharia" {...over} />,
  );
}

describe("MasterAdminsPainel (T-209)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    concederMock.mockResolvedValue({ ok: true });
    revogarMock.mockResolvedValue({ ok: true });
  });

  it("lista os Master Admins e não oferece revogar o próprio perfil", () => {
    montar();
    expect(screen.getByText("ana@vdc.test")).toBeInTheDocument();
    expect(screen.getByText("Você")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Revogar" })).toHaveLength(1);
  });

  it("revogar pede confirmação na linha e só então chama a action", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Revogar" }));
    expect(revogarMock).not.toHaveBeenCalled();
    expect(screen.getByText(/Revogar o perfil de Bruno\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar revogação" }));
    await waitFor(() => expect(revogarMock).toHaveBeenCalledWith("outro"));
    await waitFor(() => expect(refreshMock).toHaveBeenCalled());
  });

  it("cancelar a revogação não chama a action", () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Revogar" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(revogarMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Revogar" })).toBeInTheDocument();
  });

  it("conceder lista os elegíveis e chama a action com o id escolhido", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: /\+ Conceder perfil/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Conceder a Carla" }));
    await waitFor(() => expect(concederMock).toHaveBeenCalledWith("c"));
  });

  it("sem elegíveis explica quem pode receber o perfil", async () => {
    montar({ elegiveis: [] });
    fireEvent.click(screen.getByRole("button", { name: /\+ Conceder perfil/ }));
    expect(
      await screen.findByText(/Só usuários ativos de VDC Engenharia podem receber o perfil/),
    ).toBeInTheDocument();
  });

  it("erro da action aparece e não recarrega a lista", async () => {
    revogarMock.mockResolvedValue({ ok: false, error: "Sem permissão para esta operação." });
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Revogar" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar revogação" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sem permissão");
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("exceção da action (rede) mostra mensagem e não deixa o botão preso", async () => {
    revogarMock.mockRejectedValue(new Error("rede"));
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Revogar" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirmar revogação" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Falha ao gravar");
    expect(screen.getByRole("button", { name: "Confirmar revogação" })).not.toBeDisabled();
  });
});
