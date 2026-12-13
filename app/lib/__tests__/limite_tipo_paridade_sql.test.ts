/**
 * Paridade LIMITE_TIPOS (TypeScript) × CHECK de `limite_aceite.tipo`.
 * Tipo novo de limite exige DUAS listas no banco: este CHECK e as linhas de `limite_campo_regra`
 * (ver limite_regra_paridade_sql.test.ts). Sem as linhas, a obra afrouxa o tipo novo sem o trigger notar.
 */
import { describe, it, expect } from "vitest";
import { LIMITE_TIPOS } from "@/lib/limite_aceite/schema";
import { literaisDaRestricao } from "./base_sql";

describe("limite_aceite.tipo TypeScript × banco", () => {
  it("LIMITE_TIPOS = lista do CHECK limite_aceite_tipo_check", () => {
    expect([...LIMITE_TIPOS].sort()).toEqual(literaisDaRestricao("limite_aceite_tipo_check").sort());
  });
});
