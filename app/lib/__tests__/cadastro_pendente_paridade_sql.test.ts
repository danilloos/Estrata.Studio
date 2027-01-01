import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { TIPOS_CADASTRO } from "@/lib/domain/cadastro_pendente";
import { MIGRATIONS_DIR } from "./base_sql";

/** 0260: a tela tem texto e atalho para cada tipo que o banco devolve, na mesma ordem. */
it("os tipos da tela são os de cadastros_pendentes", () => {
  const sql = readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).filter((f) => f.includes("cadastros_pendentes")).sort().at(-1)!), "utf8");
  const doBanco = [...new Set([...sql.matchAll(/select \d+, '([a-z_]+)'/g)].map((m) => m[1]))];
  expect(doBanco).toEqual([...TIPOS_CADASTRO]);
});
