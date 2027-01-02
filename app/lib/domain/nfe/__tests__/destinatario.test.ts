import { describe, expect, it } from "vitest";
import { conferirDestinatario, DESTINATARIO_RECUSA, mesmaRazaoSocial, type CnpjAceito } from "../destinatario";

const LISTA: CnpjAceito[] = [{ cnpj: "11444777000161", razao_social: "Concessionaria Exemplo S.A." }];
const lido = (cnpj: string | null, nome: string | null) => ({ destinatario_cnpj: cnpj, destinatario_nome: nome });

describe("conferirDestinatario", () => {
  it("lista vazia: lista_vazia, antes de qualquer outra conferência", () => {
    expect(conferirDestinatario(lido(null, null), []).situacao).toBe("lista_vazia");
    expect(conferirDestinatario(lido("11444777000161", "X"), []).situacao).toBe("lista_vazia");
  });

  it("sem CNPJ na nota: sem_cnpj", () => {
    expect(conferirDestinatario(lido(null, "Concessionaria Exemplo S.A."), LISTA)).toEqual({
      situacao: "sem_cnpj",
      cnpj: null,
      nomeNaNota: "Concessionaria Exemplo S.A.",
      nomeNaLista: null,
    });
  });

  it("CNPJ fora da lista: fora_da_lista", () => {
    const c = conferirDestinatario(lido("11222333000181", "Outra Empresa"), LISTA);
    expect(c.situacao).toBe("fora_da_lista");
    expect(c.cnpj).toBe("11222333000181");
  });

  it("CNPJ na lista e nome diferente: nome_diferente com os dois textos", () => {
    expect(conferirDestinatario(lido("11444777000161", "Empresa Parecida Ltda"), LISTA)).toEqual({
      situacao: "nome_diferente",
      cnpj: "11444777000161",
      nomeNaNota: "Empresa Parecida Ltda",
      nomeNaLista: "Concessionaria Exemplo S.A.",
    });
  });

  it("CNPJ na lista e nome igual: aceito", () => {
    expect(conferirDestinatario(lido("11444777000161", "CONCESSIONÁRIA EXEMPLO S.A"), LISTA).situacao).toBe("aceito");
  });

  it("CNPJ com máscara na lista casa com o da nota", () => {
    const lista = [{ cnpj: "11.444.777/0001-61", razao_social: "Concessionaria Exemplo S.A." }];
    expect(conferirDestinatario(lido("11444777000161", "Concessionaria Exemplo S.A."), lista).situacao).toBe("aceito");
  });

  it("nome da nota ausente com CNPJ aceito = aceito", () => {
    expect(conferirDestinatario(lido("11444777000161", null), LISTA).situacao).toBe("aceito");
    expect(conferirDestinatario(lido("11444777000161", "  "), LISTA).situacao).toBe("aceito");
  });

  it("recusa = fora_da_lista, lista_vazia e sem_cnpj", () => {
    expect([...DESTINATARIO_RECUSA]).toEqual(["fora_da_lista", "lista_vazia", "sem_cnpj"]);
  });
});

describe("mesmaRazaoSocial", () => {
  it("razão social com acento, ponto e caixa diferente é a mesma", () => {
    expect(mesmaRazaoSocial("Concessionária  Exemplo S.A.", "CONCESSIONARIA EXEMPLO SA")).toBe(true);
    expect(mesmaRazaoSocial("Rota & Cia. (Matriz) - Ltda", "rota cia matriz ltda")).toBe(true);
  });

  it("nomes diferentes não casam", () => {
    expect(mesmaRazaoSocial("Empresa A Ltda", "Empresa B Ltda")).toBe(false);
  });
});
