import { describe, expect, it } from "vitest";
import { descreverCadastro, nomes, TIPOS_CADASTRO, type CadastroPendente } from "../cadastro_pendente";

const falta = (extra: Partial<CadastroPendente>): CadastroPendente => ({ tipo: "sem_trecho", itens: [], posso_resolver: false, resolvem: [], ...extra });

describe("cadastro pendente", () => {
  it("todo tipo diz o que falta, o efeito e o atalho", () => {
    for (const tipo of TIPOS_CADASTRO) {
      const d = descreverCadastro(falta({ tipo, itens: [{ id: "i1", nome: "Item Um" }] }), "o1");
      expect(d.falta, tipo).toMatch(/\.$/);
      expect(d.efeito, tipo).toMatch(/^Sem .+\.$/);
      expect(d.links.length, tipo).toBeGreaterThan(0);
      for (const l of d.links) expect(l.href, tipo).toMatch(/^\/[a-z]/);
    }
  });

  it("laboratório sem responsável: um atalho por laboratório, com o nome", () => {
    const d = descreverCadastro(falta({ tipo: "sem_responsavel", itens: [{ id: "l1", nome: "Lab A" }, { id: "l2", nome: "Lab B" }] }), "o1");
    expect(d.falta).toBe("Falta marcar o laboratorista responsável em Lab A ou Lab B.");
    expect(d.links).toEqual([
      { href: "/laboratorios/l1", texto: "Abrir o cadastro de Lab A" },
      { href: "/laboratorios/l2", texto: "Abrir o cadastro de Lab B" },
    ]);
  });

  it("laboratório vê as obras sem laboratório pelo nome; com obra ativa o texto fala desta obra", () => {
    expect(descreverCadastro(falta({ tipo: "sem_laboratorio", itens: [{ id: "a", nome: "Obra A" }] }), null).falta).toBe("Falta ligar um laboratório à obra Obra A.");
    expect(descreverCadastro(falta({ tipo: "sem_laboratorio", itens: [{ id: "a", nome: "A" }, { id: "b", nome: "B" }] }), null).falta).toBe("Falta ligar um laboratório a 2 obras: A e B.");
    expect(descreverCadastro(falta({ tipo: "sem_laboratorio" }), "o1").falta).toBe("Falta ligar um laboratório a esta obra.");
  });

  it("trecho e etapa levam ao cadastro da obra", () => {
    expect(descreverCadastro(falta({ tipo: "sem_trecho" }), "o1").links[0]!.href).toBe("/admin/obras/o1");
    expect(descreverCadastro(falta({ tipo: "sem_etapa" }), "o1").links[0]!.href).toBe("/admin/obras/o1");
  });

  it("lista longa mostra três nomes e conta os outros", () => {
    expect(nomes(["A"])).toBe("A");
    expect(nomes(["A", "B", "C"])).toBe("A, B e C");
    expect(nomes(["A", "B", "C", "D", "E"])).toBe("A, B, C e mais 2");
  });
});
