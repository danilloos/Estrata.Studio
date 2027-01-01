import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { TABELAS_CANCELAVEIS } from "@/lib/cancelamento/schema";
import { CODIGO_RAP, ESTADOS_DENSIDADE } from "@/lib/densidade/schema";
import { MEDIDAS_FRESAGEM, MEDIDAS_TRANSFERENCIA } from "@/lib/fresado/medida";
import { corpoDaFuncao, literais, MIGRATIONS_DIR } from "./base_sql";

const ler = (n: string) => readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith(n))!), "utf8");
const sql = ler("0265_");
const check = (nome: string) => literais(new RegExp(`constraint ${nome} check \\(([^)]*\\))`).exec(sql)![1]);

describe("paridade com as migrations 0265 e 0266", () => {
  it.each(["densidade_referencia_estado_check", "densidade_obra_estado_check"])("%s = estados da tela", (nome) => {
    expect(check(nome)).toEqual([...ESTADOS_DENSIDADE]);
  });
  it("medidas da fresagem e da transferência", () => {
    expect(check("fresagem_registro_medida_check")).toEqual([...MEDIDAS_FRESAGEM]);
    expect(check("transferencia_rap_medida_check")).toEqual([...MEDIDAS_TRANSFERENCIA]);
  });
  it("cancelar_registro aceita as tabelas da tela", () => {
    const corpo = corpoDaFuncao("cancelar_registro", sql.replaceAll("create function", "CREATE FUNCTION"));
    for (const t of TABELAS_CANCELAVEIS) expect(corpo).toContain(`'${t}'`);
  });
  it("todo estado do fresado tem valor da literatura com fonte: o saldo nunca fica sem densidade", () => {
    const linhas = ler("0266_").split("\n").filter((l) => l.includes(`('${CODIGO_RAP}'`));
    expect(linhas.map((l) => literais(l)[1])).toEqual([...ESTADOS_DENSIDADE]);
    for (const l of linhas) expect(l).toMatch(/, '(sicro|fhwa|dias)\d?', /);
  });
});
