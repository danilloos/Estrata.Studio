/**
 * Fator de pagamento do lote (0180): as colunas saem de `lote_usinagem` e vão para `lote_usinagem_fp`, cuja
 * leitura segue a regra de "Ver relatórios" (a MESMA função da 0176, uma lista de papéis só no banco).
 * A migration copia, confere a cópia e só então remove as colunas antigas, tudo na mesma transação
 * (o `migrate.sh` aplica cada arquivo com `psql -1`; por isso o arquivo não abre transação própria).
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR } from "./base_sql";

function migrationDoFp(): { arquivo: string; sql: string } {
  const arquivos = readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  for (const arquivo of arquivos) {
    const sql = readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8");
    if (/create table (if not exists )?public\.lote_usinagem_fp\b/i.test(sql)) return { arquivo, sql };
  }
  throw new Error("Nenhuma migration cria public.lote_usinagem_fp");
}

describe("lote_usinagem_fp: fator de pagamento fechado no banco", () => {
  it("vem depois da 0178 (a função de papéis já existe)", () => {
    expect(migrationDoFp().arquivo > "0178_ensaio_ver_relatorios.sql").toBe(true);
  });

  it("política de leitura restritiva, pela função de papéis (sem lista de papéis própria)", () => {
    const { sql } = migrationDoFp();
    const m = /create policy so_quem_ve_relatorios on public\.lote_usinagem_fp\b[\s\S]*?;/i.exec(sql);
    expect(m).not.toBeNull();
    expect(m![0]).toMatch(/as restrictive for select to authenticated/i);
    expect(m![0]).toContain("pode_ver_relatorios_obra_ids()");
    expect(m![0]).not.toMatch(/'(owner|admin|gestor|operador|leitor|fiscal_usina|apontador)'/);
  });

  it("copia, confere e só depois remove as colunas antigas", () => {
    const { sql } = migrationDoFp();
    const copia = sql.search(/insert into public\.lote_usinagem_fp\b/i);
    const confere = sql.search(/raise exception[^;]*c[óo]pia/i);
    const remove = sql.search(/alter table public\.lote_usinagem\s+drop column/i);
    expect(copia).toBeGreaterThan(-1);
    expect(confere).toBeGreaterThan(copia);
    expect(remove).toBeGreaterThan(confere);
    for (const col of ["fp_calculado", "fp_status", "fp_parametro_limitante", "fp_calculado_em"]) {
      expect(sql).toMatch(new RegExp(`drop column (if exists )?${col}\\b`, "i"));
    }
  });

  it("a visão de agregação passa a ler a tabela nova antes de as colunas saírem, e segue security_invoker", () => {
    const { sql } = migrationDoFp();
    const visao = sql.search(/create or replace view public\.vw_kpi_fp_medio\b/i);
    const remove = sql.search(/alter table public\.lote_usinagem\s+drop column/i);
    expect(visao).toBeGreaterThan(-1);
    expect(visao).toBeLessThan(remove);
    expect(sql).toMatch(/security_invoker\s*=\s*(true|'true')/i);
    expect(sql).toMatch(/join public\.lote_usinagem_fp\b/i);
  });

  it("tem as três travas restritivas de escrita do leitor (guarda C260 da suíte de acesso)", () => {
    const { sql } = migrationDoFp();
    for (const op of ["ins", "upd", "del"]) {
      expect(sql).toMatch(new RegExp(`create policy leitor_sem_escrita_${op} on public\\.lote_usinagem_fp as restrictive`, "i"));
    }
  });
});
