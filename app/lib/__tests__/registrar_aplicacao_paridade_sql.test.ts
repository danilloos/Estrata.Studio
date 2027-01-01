/**
 * Paridade TypeScript × banco de "Registrar aplicação" (SEC-5 itens 5 e 6). A lista de papéis do banco é a da migration
 * MAIS RECENTE que define `public.pode_registrar_aplicacao_obra_ids()` (hoje a 0187). O comportamento por papel é
 * provado em banco (C766 a C772 da suíte de acesso).
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PAPEIS_REGISTRAR_APLICACAO } from "@/lib/admin/schema";
import { MIGRATIONS_DIR, papeisEmUso } from "./base_sql";

const DEFINE = /create\s+(?:or\s+replace\s+)?function\s+public\.pode_registrar_aplicacao_obra_ids\s*\(\s*\)/i;

function migrationQueDefine(): string {
  const arquivos = readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort().reverse();
  for (const arquivo of arquivos) {
    const sql = readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8");
    if (DEFINE.test(sql)) return sql;
  }
  throw new Error("Nenhuma migration define public.pode_registrar_aplicacao_obra_ids()");
}

describe("Registrar aplicação: TypeScript × banco", () => {
  it("PAPEIS_REGISTRAR_APLICACAO = papéis de pode_registrar_aplicacao_obra_ids()", () => {
    const sql = migrationQueDefine();
    const inicio = sql.search(DEFINE);
    const abre = sql.indexOf("$$", inicio);
    const corpo = sql.slice(abre, sql.indexOf("$$", abre + 2));
    const lista = /pm\.role\s+in\s*\(([^)]*)\)/i.exec(corpo);
    if (!lista) throw new Error("Lista de papéis não achada");
    expect([...PAPEIS_REGISTRAR_APLICACAO].sort()).toEqual(papeisEmUso(lista[1]).sort());
  });

  it("leitor fica de fora; apontador e fiscal da usina entram", () => {
    expect(PAPEIS_REGISTRAR_APLICACAO).not.toContain("leitor");
    expect(PAPEIS_REGISTRAR_APLICACAO).toEqual(expect.arrayContaining(["apontador", "fiscal_usina"]));
  });

  it("pode_registrar_aplicacao(obra) usa a mesma função (uma lista só no banco)", () => {
    expect(migrationQueDefine()).toMatch(/function\s+public\.pode_registrar_aplicacao\s*\(\s*p_obra\s+uuid\s*\)[\s\S]*?pode_registrar_aplicacao_obra_ids\(\)/i);
  });
});
