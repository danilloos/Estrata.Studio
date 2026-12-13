/**
 * O título da obra é montado no SQL (`obra_tipo_rotulo`) com os mesmos rótulos do catálogo TS. Este
 * teste lê o bloco entre `ROTULOS:INICIO` e `ROTULOS:FIM` e falha se divergirem.
 */
import { describe, expect, it } from "vitest";
import { CHAVES_AMPLIACAO, TIPOS_OBRA } from "@/lib/domain/malha/tipos_obra";
import { corpoDaFuncao } from "@/lib/__tests__/base_sql";

function rotulosSql(): Map<string, string> {
  const bloco = corpoDaFuncao("obra_tipo_rotulo").split("-- ROTULOS:INICIO")[1]?.split("-- ROTULOS:FIM")[0] ?? "";
  return new Map([...bloco.matchAll(/when '([a-z_]+)' then '([^']+)'/g)].map((m) => [m[1], m[2]]));
}

describe("obra_tipo_rotulo (SQL) × TIPOS_OBRA (TS)", () => {
  it("tem exatamente as mesmas chaves e rótulos", () => {
    const ts = new Map(TIPOS_OBRA.map((t) => [t.chave, t.rotulo]));
    expect(rotulosSql()).toEqual(ts);
  });
});

describe("obra_tipo_peso_principal (SQL) × CHAVES_AMPLIACAO (TS)", () => {
  it("as chaves com peso no SQL são exatamente os tipos de ampliação de capacidade", () => {
    const chaves = [...corpoDaFuncao("obra_tipo_peso_principal").matchAll(/when '([a-z_]+)' then \d/g)].map((m) => m[1]);
    expect([...chaves].sort()).toEqual([...CHAVES_AMPLIACAO].sort());
  });
});
