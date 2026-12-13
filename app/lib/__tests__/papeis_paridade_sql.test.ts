/**
 * Paridade TypeScript × banco dos papéis (`public.user_role`).
 * O teste lê o enum do arquivo-base e de `alter type ... add value` em migrations 0002+.
 */
import { describe, it, expect } from "vitest";
import { USER_ROLES, ROLE_LABEL } from "@/lib/admin/schema";
import { baseSql, literais } from "./base_sql";

function papeisNoBanco(): string[] {
  const sql = baseSql();
  const base = /CREATE TYPE public\.user_role AS ENUM \(([^)]*)\)/.exec(sql);
  const papeis = base ? literais(base[1]) : [];
  for (const m of sql.matchAll(/alter type public\.user_role add value(?: if not exists)?\s+'([^']+)'/gi)) {
    papeis.push(m[1]);
  }
  return papeis;
}

describe("papéis TypeScript × banco", () => {
  it("USER_ROLES = enum public.user_role", () => {
    expect([...USER_ROLES].sort()).toEqual(papeisNoBanco().sort());
  });

  it("todo papel tem rótulo", () => {
    for (const r of USER_ROLES) expect(ROLE_LABEL[r]).toBeTruthy();
  });

  it("papéis fiscal_usina e apontador existem", () => {
    expect(USER_ROLES).toContain("fiscal_usina");
    expect(USER_ROLES).toContain("apontador");
  });
});
