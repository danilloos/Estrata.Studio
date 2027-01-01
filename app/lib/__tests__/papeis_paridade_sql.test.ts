/**
 * Paridade TypeScript × banco dos papéis (`public.user_role`).
 * O teste lê o enum do arquivo-base e de `alter type ... add value` em migrations 0002+.
 */
import { describe, it, expect } from "vitest";
import { USER_ROLES, ROLE_LABEL } from "@/lib/admin/schema";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR, baseSql, literais, papeisEmUso } from "./base_sql";

/** Papel novo entra por `alter type ... add value` numa migration: lê o arquivo-base e todas as migrations 0002+. */
function papeisNoBanco(): string[] {
  const sql = baseSql();
  const base = /CREATE TYPE public\.user_role AS ENUM \(([^)]*)\)/.exec(sql);
  const papeis = base ? papeisEmUso(base[1]) : [];
  const extras = readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.startsWith("0001_"))
    .map((f) => readFileSync(join(MIGRATIONS_DIR, f), "utf8"));
  for (const texto of [sql, ...extras]) {
    for (const m of texto.matchAll(/alter type public\.user_role add value(?: if not exists)?\s+'([^']+)'/gi)) {
      if (!papeis.includes(m[1])) papeis.push(m[1]);
    }
  }
  return papeis;
}

describe("papéis TypeScript × banco", () => {
  it("o banco recusa 'owner' e converte quem tinha (0262)", () => {
    const sql = readFileSync(join(MIGRATIONS_DIR, "0262_papel_unico_administrador.sql"), "utf8");
    expect(sql).toMatch(/set role = 'admin' where role = 'owner'/);
    expect(literais(/check \(([^;]*)\);/.exec(sql)![1])).toEqual(["owner"]);
    expect(USER_ROLES).not.toContain("owner");
  });

  it("USER_ROLES = enum public.user_role, menos 'owner'", () => {
    expect([...USER_ROLES].sort()).toEqual(papeisNoBanco().sort());
  });

  it("todo papel tem rótulo", () => {
    for (const r of USER_ROLES) expect(ROLE_LABEL[r]).toBeTruthy();
  });

  it("papéis fiscal_usina e apontador existem", () => {
    expect(USER_ROLES).toContain("fiscal_usina");
    expect(USER_ROLES).toContain("apontador");
  });

  it("papel laboratorio existe, com rótulo Laboratório (0226)", () => {
    expect(USER_ROLES).toContain("laboratorio");
    expect(ROLE_LABEL.laboratorio).toBe("Laboratório");
    expect(papeisNoBanco()).toContain("laboratorio");
  });
});
