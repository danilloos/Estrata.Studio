import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { FRASES_ASSINATURA, RECUSA_MUDOU_DEPOIS, RECUSA_SEM_ASSINATURA } from "@/lib/ficha/assinatura";
import { MIGRATIONS_DIR } from "./base_sql";

/** 0259: a tela reconhece as recusas pela frase; a frase tem de ser a que o banco escreve. */
const sql = readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith("0259_"))!), "utf8");

describe("paridade com a migration 0259", () => {
  it.each([...FRASES_ASSINATURA, RECUSA_MUDOU_DEPOIS, RECUSA_SEM_ASSINATURA])("o banco escreve: %s", (frase) => {
    expect(sql).toContain(`raise exception '${frase}'`);
  });

  it("toda recusa por regra de assinar_ficha tem frase na tela", () => {
    const corpo = /function public\.assinar_ficha[\s\S]+?end \$\$;/.exec(sql)![0];
    const doBanco = [...corpo.matchAll(/raise exception '([^']+)' using errcode = '(?:23514|23505|42501)'/g)].map((m) => m[1]);
    expect(doBanco.length).toBeGreaterThan(0);
    expect(doBanco.filter((f) => !(FRASES_ASSINATURA as readonly string[]).includes(f))).toEqual([]);
  });
});
