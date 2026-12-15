import { describe, it, expect } from "vitest";
import { EVENTOS_ATOMICOS, EVENTO_ACESSO_LABEL, descreverVinculo } from "@/lib/admin/schema";

/** A tela /admin/auditoria mostra os eventos de vínculo como uma frase legível, com o autor (0190). */
describe("descreverVinculo", () => {
  const base = { alvo_nome: "Beltrano", projeto_nome: "Projeto X" };

  it("incluído: 'Fulano incluiu Beltrano no projeto Projeto X como Gestor'", () => {
    expect(descreverVinculo("Fulano", { ...base, evento: "vinculo_projeto_incluido", papel: "gestor" })).toBe(
      "Fulano incluiu Beltrano no projeto Projeto X como Gestor",
    );
  });

  it("papel alterado: de um papel para outro", () => {
    expect(
      descreverVinculo("Fulano", { ...base, evento: "vinculo_projeto_papel_alterado", papel_antes: "leitor", papel: "gestor" }),
    ).toBe("Fulano mudou o papel de Beltrano no projeto Projeto X de Visualizador para Gestor");
  });

  it("removido: com o papel que tinha", () => {
    expect(descreverVinculo("Fulano", { ...base, evento: "vinculo_projeto_removido", papel_antes: "operador" })).toBe(
      "Fulano retirou Beltrano do projeto Projeto X (tinha o papel Operador)",
    );
  });

  it("sem nome de autor (linha antiga ou do sistema): 'Alguém'", () => {
    expect(descreverVinculo(null, { ...base, evento: "vinculo_projeto_incluido", papel: "gestor" })).toMatch(/^Alguém incluiu /);
  });

  it("evento que não é de vínculo, ou sem dados: null", () => {
    expect(descreverVinculo("Fulano", { evento: "usuario_bloqueado", alvo_nome: "Beltrano" })).toBeNull();
    expect(descreverVinculo("Fulano", null)).toBeNull();
    expect(descreverVinculo("Fulano", { evento: "vinculo_projeto_incluido" })).toBeNull();
  });

  it("os três tipos novos estão na lista e têm rótulo", () => {
    for (const t of ["vinculo_projeto_incluido", "vinculo_projeto_papel_alterado", "vinculo_projeto_removido"] as const) {
      expect(EVENTOS_ATOMICOS).toContain(t);
      expect(EVENTO_ACESSO_LABEL[t]).toBeTruthy();
    }
  });
});
