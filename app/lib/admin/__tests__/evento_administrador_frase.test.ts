import { describe, it, expect } from "vitest";
import { EVENTOS_ATOMICOS, EVENTO_ACESSO_LABEL, descreverAdministrador } from "@/lib/admin/schema";

/** A tela /admin/auditoria mostra promoção e rebaixamento de administrador como frase legível, com o autor (0191). */
describe("descreverAdministrador", () => {
  it("promovido: 'Fulano tornou Beltrano administrador do cliente'", () => {
    expect(descreverAdministrador("Fulano", { evento: "administrador_promovido", alvo_nome: "Beltrano" })).toBe(
      "Fulano tornou Beltrano administrador do cliente",
    );
  });

  it("rebaixado: 'Fulano retirou de Beltrano o papel de administrador do cliente'", () => {
    expect(descreverAdministrador("Fulano", { evento: "administrador_rebaixado", alvo_nome: "Beltrano" })).toBe(
      "Fulano retirou de Beltrano o papel de administrador do cliente",
    );
  });

  it("sem nome de autor: 'Alguém'; outros eventos ou sem alvo: null", () => {
    expect(descreverAdministrador(null, { evento: "administrador_promovido", alvo_nome: "Beltrano" })).toMatch(/^Alguém tornou /);
    expect(descreverAdministrador("Fulano", { evento: "usuario_bloqueado", alvo_nome: "Beltrano" })).toBeNull();
    expect(descreverAdministrador("Fulano", { evento: "administrador_promovido" })).toBeNull();
    expect(descreverAdministrador("Fulano", null)).toBeNull();
  });

  it("os dois tipos estão na lista e têm rótulo em português", () => {
    for (const t of ["administrador_promovido", "administrador_rebaixado"] as const) {
      expect(EVENTOS_ATOMICOS).toContain(t);
      expect(EVENTO_ACESSO_LABEL[t]).toBeTruthy();
    }
    expect(EVENTO_ACESSO_LABEL.administrador_promovido).toBe("Usuário tornado administrador do cliente");
    expect(EVENTO_ACESSO_LABEL.administrador_rebaixado).toBe("Papel de administrador do cliente retirado");
  });
});
