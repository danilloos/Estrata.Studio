import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock, refresh: vi.fn() }) }));
const reenviarMock = vi.fn();
const revogarMock = vi.fn();
vi.mock("@/lib/admin/usuario/actions", () => ({
  definirBloqueioUsuarioAction: vi.fn(),
  removerMembershipAction: vi.fn(),
  salvarMembershipAction: vi.fn(),
  salvarUsuarioAction: vi.fn(),
  reenviarConviteAction: (...a: unknown[]) => reenviarMock(...a),
  revogarConviteAction: (...a: unknown[]) => revogarMock(...a),
}));

import { UsuarioFormPanel } from "../[id]/UsuarioFormPanel";
import type { UsuarioRow } from "@/lib/admin/schema";

function usuario(over: Partial<UsuarioRow>): UsuarioRow {
  return {
    id: "u",
    nome: "Fulano",
    email: "fulano@x.test",
    is_tenant_admin: false,
    criado_em: "2026-09-01",
    bloqueado: false,
    ultimo_acesso: null,
    convite_pendente: false,
    convite_enviado_em: null,
    memberships: [],
    ...over,
  };
}

describe("UsuarioFormPanel — status de convite (T-168 C3)", () => {
  it("mostra 'Convite pendente' e a data do convite quando o usuário ainda não ativou", () => {
    render(
      <UsuarioFormPanel
        usuario={usuario({ convite_pendente: true, convite_enviado_em: "2026-10-01T12:00:00Z" })}
        projetos={[]}
        ehVoceMesmo={false}
      />
    );
    expect(screen.getByText("Convite pendente")).toBeTruthy();
    expect(screen.getByText(/convite enviado em 01\/10\/2026/i)).toBeTruthy();
  });

  it("não fala de convite para usuário que já ativou a conta", () => {
    render(<UsuarioFormPanel usuario={usuario({})} projetos={[]} ehVoceMesmo={false} />);
    expect(screen.getByText("Ativo")).toBeTruthy();
    expect(screen.queryByText(/convite/i)).toBeNull();
  });
});

describe("UsuarioFormPanel — reenviar e revogar convite (T-168 C5)", () => {
  const pendente = () =>
    usuario({ convite_pendente: true, convite_enviado_em: "2026-10-01T12:00:00Z" });

  beforeEach(() => {
    vi.clearAllMocks();
    reenviarMock.mockResolvedValue({ ok: true });
    revogarMock.mockResolvedValue({ ok: true });
  });

  it("botões aparecem só para convite pendente", () => {
    const { unmount } = render(
      <UsuarioFormPanel usuario={pendente()} projetos={[]} ehVoceMesmo={false} />
    );
    expect(screen.getByRole("button", { name: "Reenviar convite" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Revogar convite" })).toBeTruthy();
    unmount();

    render(<UsuarioFormPanel usuario={usuario({})} projetos={[]} ehVoceMesmo={false} />);
    expect(screen.queryByRole("button", { name: "Reenviar convite" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revogar convite" })).toBeNull();
  });

  it("reenviar chama a action e confirma o envio", async () => {
    render(<UsuarioFormPanel usuario={pendente()} projetos={[]} ehVoceMesmo={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Reenviar convite" }));

    await waitFor(() => expect(reenviarMock).toHaveBeenCalledWith("u"));
    expect(await screen.findByText("Convite reenviado.")).toBeTruthy();
  });

  it("reenvio sem e-mail enviado: avisa e oferece Copiar link (T-214 D1)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    reenviarMock.mockResolvedValue({
      ok: true,
      emailEnviado: false,
      conviteLink: "https://app.test/convite?token=xyz",
    });
    render(<UsuarioFormPanel usuario={pendente()} projetos={[]} ehVoceMesmo={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Reenviar convite" }));

    expect((await screen.findByRole("alert")).textContent).toContain("e-mail não foi enviado");
    expect(screen.queryByText("Convite reenviado.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Copiar link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://app.test/convite?token=xyz"));
  });

  it("erro do reenvio aparece em role=alert", async () => {
    reenviarMock.mockResolvedValue({ ok: false, error: "Este usuário já ativou a conta." });
    render(<UsuarioFormPanel usuario={pendente()} projetos={[]} ehVoceMesmo={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Reenviar convite" }));

    expect((await screen.findByRole("alert")).textContent).toBe("Este usuário já ativou a conta.");
  });

  it("revogar exige confirmação: o clique só abre o diálogo", () => {
    render(<UsuarioFormPanel usuario={pendente()} projetos={[]} ehVoceMesmo={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Revogar convite" }));

    expect(revogarMock).not.toHaveBeenCalled();
    expect(document.querySelector("[data-confirm-dialog]")).not.toBeNull();
  });

  it("confirmar a revogação chama a action com a justificativa e volta para a listagem", async () => {
    render(<UsuarioFormPanel usuario={pendente()} projetos={[]} ehVoceMesmo={false} />);

    fireEvent.click(screen.getByRole("button", { name: "Revogar convite" }));
    fireEvent.change(document.querySelector("[data-confirm-dialog-justificativa]")!, {
      target: { value: "E-mail digitado errado" },
    });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    await waitFor(() => expect(revogarMock).toHaveBeenCalledWith("u", "E-mail digitado errado"));
    await waitFor(() => expect(pushMock).toHaveBeenCalledWith("/admin/usuarios"));
  });
});
