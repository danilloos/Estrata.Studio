/**
 * Paridade `CAMPO_DIRECAO` + `LIMITE_NORMATIVO_DEFAULTS` (TypeScript) × linhas de `limite_campo_regra`.
 * O trigger que impede a obra de afrouxar o limite lê essa tabela. Tipo ou campo novo, ou norma/direção alterada,
 * exige migration que ajuste as linhas: este teste lê as linhas do arquivo-base e das migrations 0002+.
 */
import { describe, it, expect } from "vitest";
import { CAMPO_DIRECAO, LIMITE_NORMATIVO_DEFAULTS, LIMITE_TIPOS } from "@/lib/limite_aceite/schema";
import { baseSql } from "./base_sql";

function doBanco(): string[] {
  const sql = baseSql();
  const i = sql.indexOf("INSERT INTO public.limite_campo_regra");
  expect(i).toBeGreaterThan(-1);
  const re = /\(\s*'([a-z0-9_]+)'\s*,\s*'([a-z0-9_]+)'\s*,\s*'(min|max)'\s*,\s*(-?[0-9.]+)\s*\)/g;
  return [...sql.slice(i).matchAll(re)].map((m) => `${m[1]}.${m[2]}|${m[3]}|${Number(m[4])}`);
}

function doTs(): string[] {
  return LIMITE_TIPOS.flatMap((t) =>
    Object.entries(LIMITE_NORMATIVO_DEFAULTS[t]).map(([campo, n]) => `${t}.${campo}|${CAMPO_DIRECAO[t][campo]}|${n}`)
  );
}

describe("limite_campo_regra TypeScript × banco", () => {
  it("(tipo, campo, direção, norma) das linhas = os do schema.ts", () => {
    expect(doBanco().sort()).toEqual(doTs().sort());
  });

  it("todo campo normativo tem direção (e vice-versa)", () => {
    for (const t of LIMITE_TIPOS) {
      expect(Object.keys(CAMPO_DIRECAO[t]).sort(), t).toEqual(Object.keys(LIMITE_NORMATIVO_DEFAULTS[t]).sort());
    }
  });
});
