import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/admin/usuario/actions", () => ({
  gerarLinkSenhaUsuarioAction: vi.fn(),
  definirBloqueioUsuarioAction: vi.fn(),
  removerMembershipAction: vi.fn(),
  salvarMembershipAction: vi.fn(),
  salvarUsuarioAction: vi.fn(),
  reenviarConviteAction: vi.fn(),
  revogarConviteAction: vi.fn(),
}));

import { UsuarioFormPanel } from "../[id]/UsuarioFormPanel";
import type { UsuarioRow } from "@/lib/admin/schema";

const EMAIL_LONGO = "pessoa.com.nome.muito.comprido.sem.ponto.de.quebra@exemplo.com.br";

describe("UsuarioFormPanel: e-mail longo no título da ficha (360 px)", () => {
  it("o e-mail inteiro continua no texto e o título pode quebrar em qualquer ponto", () => {
    const u: UsuarioRow = {
      id: "u", nome: "Fulano", email: EMAIL_LONGO, is_tenant_admin: false, criado_em: "2026-09-01",
      bloqueado: false, ultimo_acesso: null, convite_pendente: false, convite_enviado_em: null, memberships: [],
    };
    render(<UsuarioFormPanel usuario={u} projetos={[]} ehVoceMesmo={false} />);
    const titulo = screen.getByText(EMAIL_LONGO);
    expect(titulo.textContent).toBe(EMAIL_LONGO);
    expect(titulo.className, "Esperava a quebra em qualquer ponto (overflow-wrap:anywhere) no título.").toContain("wrap-anywhere");
    expect(titulo.className, "Esperava min-w-0 para o título encolher dentro da linha flex.").toContain("min-w-0");
  });
});
