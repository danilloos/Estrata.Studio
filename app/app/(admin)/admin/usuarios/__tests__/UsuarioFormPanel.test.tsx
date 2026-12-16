import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const pushMock = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: pushMock, refresh: vi.fn() }) }));
const reenviarMock = vi.fn();
const revogarMock = vi.fn();
const gerarLinkMock = vi.fn();
const bloqueioMock = vi.fn();
vi.mock("@/lib/admin/usuario/actions", () => ({
  gerarLinkSenhaUsuarioAction: (...a: unknown[]) => gerarLinkMock(...a),
  definirBloqueioUsuarioAction: (...a: unknown[]) => bloqueioMock(...a),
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

describe("UsuarioFormPanel — gerar link de nova senha (0181)", () => {
  const LINK = "https://app.exemplo.test/recuperar-senha/nova?token=TOKEN-FALSO";
  const BOTAO = { name: "Gerar link de nova senha" };

  beforeEach(() => {
    vi.clearAllMocks();
    gerarLinkMock.mockResolvedValue({ ok: true, link: LINK });
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  const painel = (over: Partial<UsuarioRow> = {}, props: { podeAdministrar?: boolean; ehVoceMesmo?: boolean } = {}) =>
    render(
      <UsuarioFormPanel
        usuario={usuario({ id: "u", nome: "Ana Souza", ...over })}
        projetos={[]}
        ehVoceMesmo={props.ehVoceMesmo ?? false}
        podeAdministrar={props.podeAdministrar ?? true}
      />
    );

  it("o botão aparece só para quem administra, e só para outra pessoa que já tem senha", () => {
    painel();
    expect(screen.getByRole("button", BOTAO)).toBeTruthy();
  });

  it("sem poder de administrar: sem botão", () => {
    painel({}, { podeAdministrar: false });
    expect(screen.queryByRole("button", BOTAO)).toBeNull();
  });

  it("a própria conta: sem botão", () => {
    painel({}, { ehVoceMesmo: true });
    expect(screen.queryByRole("button", BOTAO)).toBeNull();
  });

  it("convite pendente (nunca definiu senha): sem botão; fica o 'Reenviar convite'", () => {
    painel({ convite_pendente: true, convite_enviado_em: "2026-10-01T12:00:00Z" });
    expect(screen.queryByRole("button", BOTAO)).toBeNull();
    expect(screen.getByRole("button", { name: "Reenviar convite" })).toBeTruthy();
  });

  it("o clique só abre a confirmação, com o nome, a validade e o aviso; nada é gerado antes", () => {
    painel();
    fireEvent.click(screen.getByRole("button", BOTAO));
    expect(gerarLinkMock).not.toHaveBeenCalled();
    const dialogo = document.querySelector("[data-confirm-dialog]") as HTMLElement;
    expect(dialogo.textContent).toContain(
      "Gerar um link para Ana Souza criar uma nova senha? O link vale 1 hora e funciona uma vez. Envie o link só para essa pessoa."
    );
    expect(dialogo.textContent).toContain("Gerar link");
    expect(dialogo.textContent).toContain("Cancelar");
  });

  it("confirmar com a justificativa chama a action e mostra o link uma vez, com 'Copiar link'", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    painel();
    fireEvent.click(screen.getByRole("button", BOTAO));
    fireEvent.change(document.querySelector("[data-confirm-dialog-justificativa]")!, {
      target: { value: "Sem acesso ao e-mail" },
    });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);

    await waitFor(() => expect(gerarLinkMock).toHaveBeenCalledWith("u", "Sem acesso ao e-mail"));
    expect(await screen.findByRole("button", { name: "Copiar link" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copiar link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(LINK));
  });

  it("o link não fica no navegador (nem localStorage, nem sessionStorage) e some quando o painel fecha", async () => {
    const { unmount } = painel();
    fireEvent.click(screen.getByRole("button", BOTAO));
    fireEvent.change(document.querySelector("[data-confirm-dialog-justificativa]")!, { target: { value: "motivo" } });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);
    await screen.findByRole("button", { name: "Copiar link" });
    expect(JSON.stringify({ ...window.localStorage })).not.toContain("TOKEN-FALSO");
    expect(JSON.stringify({ ...window.sessionStorage })).not.toContain("TOKEN-FALSO");

    unmount();
    painel();
    expect(screen.queryByRole("button", { name: "Copiar link" })).toBeNull();
    expect(document.body.textContent).not.toContain("TOKEN-FALSO");
  });

  it("recusa da action: a frase aparece no diálogo, nenhum link é mostrado", async () => {
    gerarLinkMock.mockResolvedValue({ ok: false, error: "Sem permissão para esta operação." });
    painel();
    fireEvent.click(screen.getByRole("button", BOTAO));
    fireEvent.change(document.querySelector("[data-confirm-dialog-justificativa]")!, { target: { value: "motivo" } });
    fireEvent.click(document.querySelector("[data-confirm-dialog-confirmar]")!);
    await waitFor(() => expect(gerarLinkMock).toHaveBeenCalled());
    expect(await screen.findByText("Sem permissão para esta operação.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Copiar link" })).toBeNull();
  });
});

describe("UsuarioFormPanel — bloquear exige motivo, liberar não (DECISÃO-222)", () => {
  const texto = () => document.querySelector("[data-confirm-dialog-justificativa]") as HTMLTextAreaElement;
  const confirmar = () => document.querySelector("[data-confirm-dialog-confirmar]") as HTMLButtonElement;

  beforeEach(() => {
    vi.clearAllMocks();
    bloqueioMock.mockResolvedValue({ ok: true });
  });

  it("Bloquear acesso só abre o diálogo; nada é chamado antes de confirmar", () => {
    render(<UsuarioFormPanel usuario={usuario({})} projetos={[]} ehVoceMesmo={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Bloquear acesso" }));
    expect(bloqueioMock).not.toHaveBeenCalled();
    expect(document.querySelector("[data-confirm-dialog]")).not.toBeNull();
  });

  it("o botão de confirmar fica desativado com o motivo vazio ou só com espaços; o campo tem limite de 500", () => {
    render(<UsuarioFormPanel usuario={usuario({})} projetos={[]} ehVoceMesmo={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Bloquear acesso" }));
    expect(confirmar().disabled).toBe(true);
    fireEvent.change(texto(), { target: { value: "    " } });
    expect(confirmar().disabled).toBe(true);
    expect(texto().maxLength).toBe(500);
    expect(screen.getByText("4/500")).toBeTruthy();
    expect(document.querySelector("[data-confirm-dialog]")!.textContent).toMatch(/obrigat/i);
  });

  it("com motivo, chama a action com (id, true, motivo)", async () => {
    render(<UsuarioFormPanel usuario={usuario({})} projetos={[]} ehVoceMesmo={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Bloquear acesso" }));
    fireEvent.change(texto(), { target: { value: "Pessoa saiu da empresa" } });
    fireEvent.click(confirmar());
    await waitFor(() => expect(bloqueioMock).toHaveBeenCalledWith("u", true, "Pessoa saiu da empresa"));
  });

  it("recusa da action aparece no diálogo, que continua aberto", async () => {
    bloqueioMock.mockResolvedValue({ ok: false, error: "Escreva o motivo do bloqueio." });
    render(<UsuarioFormPanel usuario={usuario({})} projetos={[]} ehVoceMesmo={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Bloquear acesso" }));
    fireEvent.change(texto(), { target: { value: "x" } });
    fireEvent.click(confirmar());
    expect(await screen.findByText("Escreva o motivo do bloqueio.")).toBeTruthy();
    expect(document.querySelector("[data-confirm-dialog]")).not.toBeNull();
  });

  it("Liberar acesso: mesmo diálogo, confirmar vale com o motivo vazio, que vai como texto vazio", async () => {
    render(<UsuarioFormPanel usuario={usuario({ bloqueado: true })} projetos={[]} ehVoceMesmo={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Liberar acesso" }));
    expect(bloqueioMock).not.toHaveBeenCalled();
    expect(confirmar().disabled).toBe(false);
    fireEvent.click(confirmar());
    await waitFor(() => expect(bloqueioMock).toHaveBeenCalledWith("u", false, ""));
  });

  it("os diálogos de revogar convite e de link de senha também mostram o limite de 500", () => {
    render(
      <UsuarioFormPanel
        usuario={usuario({ convite_pendente: true, convite_enviado_em: "2026-10-01T12:00:00Z" })}
        projetos={[]}
        ehVoceMesmo={false}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Revogar convite" }));
    expect(texto().maxLength).toBe(500);
  });
});
