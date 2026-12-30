/**
 * Item 3 (campo): a tabela `ensaio` (resultados da carta de controle) fecha para fiscal da usina e apontador,
 * no mesmo molde das quatro políticas da 0176 e com a MESMA função (uma lista de papéis só no banco).
 * A lista de papéis continua sendo lida da função da 0176 em `ver_relatorios_paridade_sql.test.ts`.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR } from "./base_sql";

const POLITICA = /create policy so_quem_ve_relatorios on public\.ensaio\b[\s\S]*?;/i;

function migrationDaPolitica(): { arquivo: string; politica: string } {
  const arquivos = readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  for (const arquivo of arquivos) {
    const m = POLITICA.exec(readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8"));
    if (m) return { arquivo, politica: m[0] };
  }
  throw new Error("Nenhuma migration cria a política so_quem_ve_relatorios em public.ensaio");
}

describe("ensaio: política de leitura de relatório", () => {
  it("é restritiva, só de leitura, e usa a função de papéis (sem lista de papéis própria)", () => {
    const { politica } = migrationDaPolitica();
    expect(politica).toMatch(/as restrictive for select to authenticated/i);
    expect(politica).toContain("pode_ver_relatorios_obra_ids()");
    expect(politica).not.toMatch(/'(owner|admin|gestor|operador|leitor|fiscal_usina|apontador)'/);
  });

  it("vem depois da 0176 (que define a função)", () => {
    const { arquivo } = migrationDaPolitica();
    expect(arquivo > "0176_ver_relatorios.sql").toBe(true);
  });
});
