/**
 * Paridade TypeScript × banco das listas da monitoração do pavimento (SEC-5 item 5).
 * A fonte é a migration 0268 (`db/migrations/0268_monitoracao_pavimento.sql`); ela escreve `constraint ... check` em minúsculas.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { MIGRATIONS_DIR, literais } from "@/lib/__tests__/base_sql";
import { FORMATOS, PARAMETROS, PISTAS, REFERENCIAS_KM, SENTIDOS, SITUACOES } from "../schema";

const SQL = readFileSync(join(MIGRATIONS_DIR, "0268_monitoracao_pavimento.sql"), "utf8");

function daRestricao(nome: string): string[] {
  const m = new RegExp(`constraint ${nome} check \\(([^\\n]*)`, "i").exec(SQL);
  if (!m) throw new Error(`Restrição ${nome} não achada na 0268`);
  return literais(m[1]);
}

/** Os resultados (`then 'x'` / `else 'x'`) do `case` que dá `situacao` na view de situação. */
function situacoesDaView(): string[] {
  const fim = SQL.indexOf("end as situacao");
  const ini = SQL.lastIndexOf("case when l.valor is null", fim);
  if (ini < 0 || fim < 0) throw new Error("Bloco da situação não achado na 0268");
  return [...SQL.slice(ini, fim).matchAll(/(?:then|else) '([^']*)'/g)].map((m) => m[1]);
}

const CASOS: [string, readonly string[], () => string[]][] = [
  ["leitura_pavimento.parametro", PARAMETROS, () => daRestricao("leitura_pavimento_parametro_check")],
  ["leitura_pavimento.sentido", SENTIDOS, () => daRestricao("leitura_pavimento_sentido_check")],
  ["leitura_pavimento.pista", PISTAS, () => daRestricao("leitura_pavimento_pista_check")],
  ["carga_pavimento.formato", FORMATOS, () => daRestricao("carga_pavimento_formato_check")],
  ["carga_pavimento.referencia_km", REFERENCIAS_KM, () => daRestricao("carga_pavimento_referencia_check")],
  ["situação da leitura (view)", SITUACOES, situacoesDaView],
];

describe("monitoração do pavimento: TypeScript × banco", () => {
  it.each(CASOS)("%s", (_nome, ts, doBanco) => {
    expect([...ts].sort()).toEqual([...new Set(doBanco())].sort());
  });
});
