import { describe, it, expect } from "vitest";
import { mensagemErroBanco } from "../erro";

const MSG = {
  rls: "sem acesso",
  duplicado: "ja existe",
  referencia: "ref invalida",
  checagem: "valor invalido",
  exclusao: "sobreposto",
  padrao: "falhou",
};

describe("mensagemErroBanco", () => {
  it.each([
    ["42501", "sem acesso"],
    ["23505", "ja existe"],
    ["23503", "ref invalida"],
    ["23514", "valor invalido"],
    ["23P01", "sobreposto"],
  ])("SQLSTATE %s escolhe a frase da classe", (code, esperado) => {
    expect(mensagemErroBanco({ code, message: "x" }, MSG)).toBe(esperado);
  });

  it("sem código, classifica pelo texto", () => {
    expect(mensagemErroBanco({ message: 'duplicate key value violates unique constraint "a"' }, MSG)).toBe("ja existe");
  });

  it("classe sem frase no módulo cai em padrao", () => {
    expect(mensagemErroBanco({ code: "23503" }, { padrao: "falhou", rls: "x" })).toBe("falhou");
  });

  it("erro desconhecido, vazio, null ou undefined cai em padrao", () => {
    expect(mensagemErroBanco({ message: "boom" }, MSG)).toBe("falhou");
    expect(mensagemErroBanco({}, MSG)).toBe("falhou");
    expect(mensagemErroBanco(null, MSG)).toBe("falhou");
    expect(mensagemErroBanco(undefined, MSG)).toBe("falhou");
  });
});
