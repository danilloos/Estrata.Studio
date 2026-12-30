/**
 * Paridade SQL ↔ TS da emissão da ficha antes da validação (0228_ficha_emissao).
 * A lista de situações da tabela lê o texto da migration; o resto confere as regras de acesso escritas nela.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FICHA_STATUSES } from "../status";
import { fichaPrecisaDeMarca } from "../emissao";
import { literais, MIGRATIONS_DIR } from "@/lib/__tests__/base_sql";

const sql = readFileSync(join(MIGRATIONS_DIR, "0228_ficha_emissao.sql"), "utf8");

describe("ficha_emissao: lista de situações", () => {
  it("ficha_status aceita exatamente as situações que `fichaPrecisaDeMarca` marca (todas menos validado)", () => {
    const m = /constraint ficha_emissao_ficha_status_check\s+check \([^=]*= any \(array\[([^\]]*)\]/.exec(sql);
    expect(m, "restrição ficha_emissao_ficha_status_check").not.toBeNull();
    expect(literais(m![1]).sort()).toEqual(FICHA_STATUSES.filter(fichaPrecisaDeMarca).sort());
  });
});

describe("ficha_emissao: texto da migration", () => {
  it("authenticated só lê (sem INSERT, UPDATE nem DELETE) e a gravação é por função definer", () => {
    expect(sql).toContain("grant select on table public.ficha_emissao to authenticated;");
    expect(sql).not.toMatch(/grant [^;]*(insert|update|delete)[^;]* on table public\.ficha_emissao to authenticated/i);
    expect(sql).toMatch(/function public\.registrar_emissao_ficha\(p_ficha uuid\)[\s\S]*security definer[\s\S]*set search_path to 'public'/);
    expect(sql).toContain("revoke all on function public.registrar_emissao_ficha(uuid) from public, anon;");
    expect(sql).toContain("grant execute on function public.registrar_emissao_ficha(uuid) to authenticated;");
  });

  it("quem emite é quem preenche E vê a ficha, pelas funções da 0226 (sem lista de papéis nova)", () => {
    expect(sql).toContain("public.pode_ver_fichas(f.obra_id) and (f.status = 'reprovado' or public.pode_preencher_ficha(f.obra_id))");
    expect(sql).not.toMatch(/'(owner|admin|gestor|operador|leitor|laboratorio)'/);
  });

  it("autor vem da sessão; cliente e obra vêm da ficha; ficha validada recusa", () => {
    expect(sql).toContain("v_uid uuid := auth.uid();");
    expect(sql).toContain("x.tenant_id = v_tenant");
    expect(sql).toContain("if f.status = 'validado' then");
  });

  it("a trilha não depende da ficha: sem chave estrangeira para ela, com código e tipo copiados", () => {
    expect(sql).not.toMatch(/references public\.ficha_en_saio/);
    expect(sql).toContain("ficha_codigo text not null");
    expect(sql).toContain("ficha_fe_code text not null");
  });

  it("a trava do laboratório e as três travas de leitor existem na tabela nova", () => {
    for (const nome of ["laboratorio_sem_leitura", "leitor_sem_escrita_ins", "leitor_sem_escrita_upd", "leitor_sem_escrita_del"]) {
      expect(sql, nome).toContain(`create policy ${nome} on public.ficha_emissao as restrictive`);
    }
  });
});
