import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

/**
 * 0198: a obra ganha a coluna `contrato` (texto curto, opcional). Lê a migration e trava o que acompanha a coluna:
 * limite por CHECK (1 a 120 caracteres, como `localizacao_estudo_ref`), trilha de auditoria só na mudança do contrato,
 * herança na obra dividida por TH, sem privilégio por coluna (obra usa privilégio de tabela + RLS de administrador).
 */
const sql = readFileSync(join(__dirname, "..", "..", "..", "db", "migrations", "0198_obra_contrato.sql"), "utf8");

describe("0198 obra.contrato", () => {
  it("cria a coluna de texto opcional e o CHECK de tamanho 1 a 120", () => {
    expect(sql).toMatch(/alter table public\.obra\s+add column contrato text/i);
    expect(sql).toMatch(/constraint obra_contrato_tamanho\s+check \(contrato is null or length\(btrim\(contrato\)\) between 1 and 120\)/i);
  });

  it("entra na trilha: gatilho de auditoria só quando o contrato muda", () => {
    expect(sql).toMatch(/create trigger trg_audit_obra_contrato\s+after update of contrato on public\.obra/i);
    expect(sql).toMatch(/when \(old\.contrato is distinct from new\.contrato\)/i);
    expect(sql).toMatch(/execute function public\.fn_auditoria\(\)/i);
  });

  it("a obra dividida herda o contrato da origem quando não traz o próprio", () => {
    expect(sql).toMatch(/create trigger trg_obra_contrato_herdar\s+before insert on public\.obra/i);
    expect(sql).toMatch(/obra_origem_id is not null/i);
    expect(sql).toMatch(/new\.contrato is null/i);
  });

  it("não mexe em política nem em privilégio: obra tem GRANT de tabela e RLS de administrador", () => {
    expect(sql).not.toMatch(/create policy|drop policy|grant |revoke /i);
  });
});
