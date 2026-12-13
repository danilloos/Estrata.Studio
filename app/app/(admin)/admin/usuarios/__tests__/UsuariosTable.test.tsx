import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

import { UsuariosTable } from "../UsuariosTable";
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

function linhaDe(nome: string) {
  return screen.getByText(nome).closest("tr")!;
}

describe("UsuariosTable — coluna Acesso (T-168 C3)", () => {
  it("mostra 'Convite pendente' e último acesso 'nunca' para convite não aceito", () => {
    render(
      <UsuariosTable
        rows={[usuario({ id: "p", nome: "Pendente", convite_pendente: true, convite_enviado_em: "2026-10-01T12:00:00Z" })]}
      />
    );
    const linha = within(linhaDe("Pendente"));
    expect(linha.getByText("Convite pendente")).toBeTruthy();
    expect(linha.getByText("nunca")).toBeTruthy();
    expect(linha.queryByText("Ativo")).toBeNull();
  });

  it("Bloqueado tem prioridade sobre convite pendente", () => {
    render(<UsuariosTable rows={[usuario({ id: "b", nome: "Barrado", bloqueado: true, convite_pendente: true })]} />);
    const linha = within(linhaDe("Barrado"));
    expect(linha.getByText("Bloqueado")).toBeTruthy();
    expect(linha.queryByText("Convite pendente")).toBeNull();
  });

  it("usuário confirmado aparece como Ativo", () => {
    render(<UsuariosTable rows={[usuario({ id: "a", nome: "Ativa", ultimo_acesso: "2026-09-20T10:00:00Z" })]} />);
    const linha = within(linhaDe("Ativa"));
    expect(linha.getByText("Ativo")).toBeTruthy();
    expect(linha.getByText("20/09/2026")).toBeTruthy();
  });
});
