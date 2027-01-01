import { describe, it, expect } from "vitest";
import { classificarErroBanco, SQLSTATES_PERIODO } from "../erro";

describe("classificarErroBanco", () => {
  it.each([
    ["42501", "rls"],
    ["23505", "duplicado"],
    ["23503", "referencia"],
    ["23514", "checagem"],
    ["23P01", "exclusao"],
    ["28000", "sessao"],
    // T-250 6c: 40001 = "tente de novo" (carga ainda não sincronizada, corrida no índice único).
    ["40001", "repetir"],
    // T-272 F8: SQLSTATEs customizados da trava de período de medição.
    ["PM001", "periodo_nao_aberto"],
    ["PM002", "periodo_com_aplicacao_aberta"],
    ["PM003", "periodo_a_escolher"],
    // 0263: receita sem aprovação e obra parada.
    ["RC001", "receita_nao_aprovada"],
    ["OB001", "obra_parada"],
    // P-04: função ainda não criada (app novo num banco sem a migration) — Postgres e serviço de dados.
    ["42883", "funcao_inexistente"],
    ["PGRST202", "funcao_inexistente"],
  ] as const)("código %s → %s", (code, esperado) => {
    expect(classificarErroBanco({ code, message: "texto qualquer" })).toBe(esperado);
  });

  it("SQLSTATES_PERIODO lista os três códigos de período", () => {
    expect([...SQLSTATES_PERIODO].sort()).toEqual(["PM001", "PM002", "PM003"]);
  });

  it("o código vence a mensagem", () => {
    expect(classificarErroBanco({ code: "23505", message: "violates row-level security policy" })).toBe("duplicado");
  });

  it.each([
    ['new row violates row-level security policy for table "x"', "rls"],
    ['duplicate key value violates unique constraint "x_key"', "duplicado"],
    ['violates unique constraint "x"', "duplicado"],
    ['violates foreign key constraint "x_fk"', "referencia"],
    ['violates check constraint "x_check"', "checagem"],
    ['conflicting key value violates exclusion constraint "x"', "exclusao"],
  ] as const)("sem código, pela mensagem: %s", (message, esperado) => {
    expect(classificarErroBanco({ message })).toBe(esperado);
  });

  it("desconhecido e vazio → outro", () => {
    expect(classificarErroBanco({ message: "boom" })).toBe("outro");
    expect(classificarErroBanco({})).toBe("outro");
  });
});
