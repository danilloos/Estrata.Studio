/**
 * Paridade TypeScript × banco de "Ver relatórios" (SEC-5 itens 5 e 6). A lista de papéis do banco é a
 * da migration MAIS RECENTE que define `public.pode_ver_relatorios_obra_ids()` (hoje a 0176); migration
 * nova que redefinir a função passa a ser a lida aqui sem mudar o teste.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PAPEIS_VER_RELATORIOS } from "@/lib/admin/schema";
import { MIGRATIONS_DIR, papeisEmUso } from "./base_sql";

const DEFINE = /create\s+(?:or\s+replace\s+)?function\s+public\.pode_ver_relatorios_obra_ids\s*\(\s*\)/i;

function migrationQueDefine(): { arquivo: string; sql: string } {
  const arquivos = readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort().reverse();
  for (const arquivo of arquivos) {
    const sql = readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8");
    if (DEFINE.test(sql)) return { arquivo, sql };
  }
  throw new Error("Nenhuma migration define public.pode_ver_relatorios_obra_ids()");
}

function papeisNoBanco(): string[] {
  const { sql } = migrationQueDefine();
  const inicio = sql.search(DEFINE);
  const abre = sql.indexOf("$$", inicio);
  const corpo = sql.slice(abre, sql.indexOf("$$", abre + 2));
  const lista = /pm\.role\s+in\s*\(([^)]*)\)/i.exec(corpo);
  if (!lista) throw new Error("Lista de papéis não achada em pode_ver_relatorios_obra_ids()");
  return papeisEmUso(lista[1]);
}

describe("Ver relatórios: TypeScript × banco", () => {
  it("PAPEIS_VER_RELATORIOS = papéis de pode_ver_relatorios_obra_ids()", () => {
    expect([...PAPEIS_VER_RELATORIOS].sort()).toEqual(papeisNoBanco().sort());
  });

  it("pode_ver_relatorios(obra) usa a mesma função (uma lista só no banco)", () => {
    const { sql } = migrationQueDefine();
    expect(sql).toMatch(/function\s+public\.pode_ver_relatorios\s*\(\s*p_obra\s+uuid\s*\)[\s\S]*?pode_ver_relatorios_obra_ids\(\)/i);
  });

  it("as políticas de leitura de relatório usam a função, não uma lista de papéis", () => {
    const { sql } = migrationQueDefine();
    const politicas = [...sql.matchAll(/create policy so_quem_ve_relatorios on public\.(\w+)[\s\S]*?;/gi)];
    expect(politicas.map((m) => m[1]).sort()).toEqual(["ficha_en_saio", "plano_qualidade_meta", "tarefa", "tarefa_nc"]);
    for (const m of politicas) {
      expect(m[0]).toMatch(/as restrictive for select/i);
      expect(m[0]).toContain("pode_ver_relatorios_obra_ids()");
      expect(m[0]).not.toMatch(/'(owner|admin|gestor|operador|leitor|fiscal_usina|apontador)'/);
    }
  });
});
