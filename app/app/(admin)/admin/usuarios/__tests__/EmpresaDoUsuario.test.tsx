import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/**
 * Vínculo da pessoa com uma empresa (0270), na tela do usuário. Só o administrador grava; quem está ligado lê os contratos da
 * empresa, sem escrever. "Sem empresa" desliga.
 */
const h = vi.hoisted(() => ({ ligar: vi.fn(), refresh: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: h.refresh }) }));
vi.mock("@/lib/contratos/actions", () => ({ ligarEmpresaAction: (...a: unknown[]) => h.ligar(...a) }));

import { EmpresaDoUsuario } from "../[id]/EmpresaDoUsuario";

const PESSOA = "00000000-0000-0000-0000-0000000000b1";
const E1 = "00000000-0000-0000-0000-0000000000f1";
const U1 = "00000000-0000-0000-0000-0000000000f2";
const EMPRESAS = [
  { id: E1, tipo: "empreiteira" as const, nome: "TESTE Empreiteira Alfa" },
  { id: U1, tipo: "usina" as const, nome: "TESTE Usina Beta" },
];

beforeEach(() => {
  h.ligar.mockReset().mockResolvedValue({ ok: true });
  h.refresh.mockReset();
});

describe("EmpresaDoUsuario", () => {
  it("administrador liga a pessoa a uma empresa na tela de usuários", async () => {
    render(<EmpresaDoUsuario userId={PESSOA} empresas={EMPRESAS} atual={null} podeAdministrar />);
    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: `usina:${U1}` } });
    fireEvent.click(screen.getByRole("button", { name: /salvar empresa/i }));
    await waitFor(() => expect(h.ligar).toHaveBeenCalledWith(PESSOA, `usina:${U1}`));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(await screen.findByText("Salvo.")).toBeInTheDocument();
  });

  it("mostra a empresa atual e deixa desligar com 'Sem empresa'", async () => {
    render(<EmpresaDoUsuario userId={PESSOA} empresas={EMPRESAS} atual={{ tipo: "empreiteira", id: E1 }} podeAdministrar />);
    expect(screen.getByLabelText("Empresa")).toHaveValue(`empreiteira:${E1}`);
    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /salvar empresa/i }));
    await waitFor(() => expect(h.ligar).toHaveBeenCalledWith(PESSOA, ""));
  });

  it("a frase de recusa do servidor aparece na tela", async () => {
    h.ligar.mockResolvedValue({ ok: false, error: "Só o administrador do cliente liga a pessoa a uma empresa." });
    render(<EmpresaDoUsuario userId={PESSOA} empresas={EMPRESAS} atual={null} podeAdministrar />);
    fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: `empreiteira:${E1}` } });
    fireEvent.click(screen.getByRole("button", { name: /salvar empresa/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Só o administrador do cliente liga a pessoa a uma empresa.");
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("quem não administra só lê: sem seletor nem botão", () => {
    render(<EmpresaDoUsuario userId={PESSOA} empresas={EMPRESAS} atual={{ tipo: "usina", id: U1 }} podeAdministrar={false} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByLabelText("Empresa")).toBeNull();
    expect(screen.getByText("TESTE Usina Beta")).toBeInTheDocument();
  });
});
