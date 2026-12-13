import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const convidarMock = vi.fn();
vi.mock("@/lib/admin/usuario/actions", () => ({
  convidarUsuarioAction: (input: unknown) => convidarMock(input),
}));

import { ConvidarUsuarioPanel } from "../ConvidarUsuarioPanel";

const PROJETO = { id: "44444444-4444-4444-4444-444444444444", nome: "Concessão do convite" };

/**
 * D-C (validação em produção, 2026-09-28): o convite sugere
 * OPERADOR por padrão — quem precisa de mais recebe depois.
 */
describe("ConvidarUsuarioPanel — papel padrão (D-C)", () => {
  it("abre com o papel Operador selecionado e envia operador + projeto escolhido", async () => {
    convidarMock.mockResolvedValue({ ok: true });
    render(<ConvidarUsuarioPanel projetos={[PROJETO]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Convidar usuário" }));

    const papel = screen.getByRole("combobox", { name: "Papel" }) as HTMLSelectElement;
    expect(papel.value).toBe("operador");

    fireEvent.change(screen.getByRole("textbox", { name: "Nome" }), { target: { value: "Pessoa Nova" } });
    fireEvent.change(screen.getByRole("textbox", { name: "E-mail" }), { target: { value: "novo@cliente.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar convite" }));

    await waitFor(() =>
      expect(convidarMock).toHaveBeenCalledWith({
        email: "novo@cliente.com",
        nome: "Pessoa Nova",
        projeto_id: PROJETO.id,
        role: "operador",
      })
    );
  });
});

// T-214 D1: falha de envio visível + "Copiar link" para o admin mandar por outro canal.
describe("ConvidarUsuarioPanel — resultado real do envio", () => {
  it("e-mail não enviado: avisa o admin e oferece Copiar link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    convidarMock.mockResolvedValue({
      ok: true,
      emailEnviado: false,
      conviteLink: "https://app.test/convite?token=abc",
    });
    render(<ConvidarUsuarioPanel projetos={[PROJETO]} />);
    fireEvent.click(screen.getByRole("button", { name: "+ Convidar usuário" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Nome" }), { target: { value: "Pessoa Nova" } });
    fireEvent.change(screen.getByRole("textbox", { name: "E-mail" }), { target: { value: "novo@cliente.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar convite" }));

    expect((await screen.findByRole("alert")).textContent).toContain("e-mail não foi enviado");
    fireEvent.click(screen.getByRole("button", { name: "Copiar link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("https://app.test/convite?token=abc"));
  });
});
