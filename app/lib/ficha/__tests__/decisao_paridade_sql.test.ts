/**
 * Paridade SQL ↔ TS do histórico de decisões da ficha (0182_ficha_decisao).
 * Listas de valores da tabela `ficha_decisao` (status e origem) leem o texto da migration.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FICHA_STATUSES } from "../status";
import { FICHA_DECISAO_ORIGENS } from "../decisao";
import { literais, MIGRATIONS_DIR } from "@/lib/__tests__/base_sql";

const sql = readFileSync(join(MIGRATIONS_DIR, "0182_ficha_decisao.sql"), "utf8");

function lista(constraint: string): string[] {
  const m = new RegExp(`constraint ${constraint}\\s+check \\([^=]*= any \\(array\\[([^\\]]*)\\]`).exec(sql);
  expect(m, `restrição ${constraint}`).not.toBeNull();
  return literais(m![1]);
}

describe("ficha_decisao — listas de valores", () => {
  it("de_status e para_status aceitam exatamente os status da ficha", () => {
    expect(lista("ficha_decisao_de_status_check").sort()).toEqual([...FICHA_STATUSES].sort());
    expect(lista("ficha_decisao_para_status_check").sort()).toEqual([...FICHA_STATUSES].sort());
  });
  it("origem aceita exatamente FICHA_DECISAO_ORIGENS", () => {
    expect(lista("ficha_decisao_origem_check").sort()).toEqual([...FICHA_DECISAO_ORIGENS].sort());
  });
});

describe("ficha_decisao — texto da migration", () => {
  it("o gatilho só dispara em mudança de status e o autor vem de auth.uid()", () => {
    expect(sql).toContain("after update of status on public.ficha_en_saio");
    expect(sql).toContain("when (old.status is distinct from new.status)");
    expect(sql).toContain("v_autor uuid := auth.uid();");
  });
  it("authenticated só lê (sem INSERT, UPDATE nem DELETE)", () => {
    expect(sql).toContain("grant select on table public.ficha_decisao to authenticated;");
    expect(sql).not.toMatch(/grant [^;]*(insert|update|delete)[^;]* on table public\.ficha_decisao to authenticated/i);
  });
  it("a trilha não depende da ficha: sem chave estrangeira para ela e com código e tipo de ensaio copiados", () => {
    expect(sql).not.toMatch(/references public\.ficha_en_saio/);
    expect(sql).toContain("ficha_codigo text not null");
    expect(sql).toContain("ficha_fe_code text not null");
  });
  it("o administrador do cliente lê o evento cuja ficha foi apagada", () => {
    expect(sql).toMatch(/public\.is_tenant_admin\(\)[\s\S]*ficha_id in \(select id from public\.ficha_en_saio\)/);
  });
  it("a leitura usa a função de relatórios da 0176, sem lista de papéis nova", () => {
    expect(sql).toContain("pode_ver_relatorios_obra_ids()");
    expect(sql).not.toMatch(/'(owner|gestor|operador|leitor)'/);
  });
  it("não mexe na função comum de auditoria", () => {
    expect(sql).not.toMatch(/create (or replace )?function public\.fn_auditoria\b/);
  });
});
