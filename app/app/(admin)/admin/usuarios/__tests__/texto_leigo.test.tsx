import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

/**
 * Q-09 (r2): texto de tela para pessoa leiga. Nada de nome de papel de banco, código de tarefa
 * nem termo em inglês (`service_role`, `T-74`, `Membership`).
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/admin/usuario/actions", () => ({
  definirBloqueioUsuarioAction: vi.fn(),
  removerMembershipAction: vi.fn(),
  salvarMembershipAction: vi.fn(),
  salvarUsuarioAction: vi.fn(),
  reenviarConviteAction: vi.fn(),
  revogarConviteAction: vi.fn(),
}));
vi.mock("@/lib/admin/queries", () => ({ listProjetos: async () => [], listUsuarios: async () => [] }));
vi.mock("@/lib/notifications/enviar", () => ({ emailConfigurado: () => true }));
vi.mock("../UsuariosTable", () => ({ UsuariosTable: () => null }));
vi.mock("../ConvidarUsuarioPanel", () => ({ ConvidarUsuarioPanel: () => null }));

import AdminUsuariosPage from "../page";
import { UsuarioFormPanel } from "../[id]/UsuarioFormPanel";

const TERMO_TECNICO = /service_role|T-74|membership|column-level/i;

describe("/admin/usuarios — texto para leigo", () => {
  it("a lista não mostra termo técnico", async () => {
    const { container } = render(await AdminUsuariosPage());
    expect(container.textContent).not.toMatch(TERMO_TECNICO);
    expect(container.textContent).toMatch(/Só o administrador do cliente promove ou bloqueia acesso/);
  });

  it("o detalhe do usuário não mostra termo técnico", () => {
    const { container } = render(
      <UsuarioFormPanel
        usuario={{
          id: "u", nome: "Fulano", email: "fulano@exemplo.com.br", is_tenant_admin: false, criado_em: "2026-09-01",
          bloqueado: false, ultimo_acesso: null, convite_pendente: false, convite_enviado_em: null, memberships: [],
        }}
        projetos={[]}
        ehVoceMesmo={false}
      />
    );
    expect(container.textContent).not.toMatch(TERMO_TECNICO);
  });
});
