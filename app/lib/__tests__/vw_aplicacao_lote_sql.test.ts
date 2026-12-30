import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";

/**
 * 0197 (DECISÃO-223): a visão `vw_aplicacao_lote` e o peso por descarga. Lê a migration e trava o que não pode mudar sem
 * querer: `security_invoker`, a mesma regra de "descarga válida" do gatilho de quantidade, o peso só de descarga visível,
 * sem acesso para anon e sem tabela aplicação x carga (a carga inteira vai para uma só aplicação).
 */
const MIGRATIONS_DIR = join(__dirname, "..", "..", "..", "db", "migrations");
const sql = readFileSync(join(MIGRATIONS_DIR, "0197_vw_aplicacao_lote.sql"), "utf8");
const base = readFileSync(join(MIGRATIONS_DIR, "0001_base.sql"), "utf8");

describe("0197 vw_aplicacao_lote", () => {
  it("é security_invoker e não é lida por anon", () => {
    expect(sql).toMatch(/create view public\.vw_aplicacao_lote with \(security_invoker = true\)/i);
    expect(sql).toMatch(/revoke all on public\.vw_aplicacao_lote from public, anon/i);
    expect(sql).toMatch(/grant select on public\.vw_aplicacao_lote to authenticated/i);
  });

  it("usa a mesma regra de descarga válida do gatilho de quantidade da aplicação", () => {
    const gatilho = /fn_aplicacao_quantidade_descarga\(\)[\s\S]*?\$\$;/.exec(base)?.[0] ?? "";
    expect(gatilho).toMatch(/d\.status = 'registrada'/);
    expect(gatilho).toMatch(/coalesce\(d\.conferencia_status, 'aceita'\) = 'aceita'/);
    expect(sql).toMatch(/d\.status = 'registrada'/);
    expect(sql).toMatch(/coalesce\(d\.conferencia_status, 'aceita'\) = 'aceita'/);
  });

  it("o peso só sai de descarga que o chamador pode ler (mesmo cliente; administrador, obra ou usina)", () => {
    const fn = /create or replace function public\.fn_descarga_peso_t[\s\S]*?as \$\$[\s\S]*?\n\$\$;/i.exec(sql)?.[0] ?? "";
    expect(fn).toMatch(/security definer/i);
    expect(fn).toMatch(/current_tenant_id\(\)/);
    expect(fn).toMatch(/is_tenant_admin\(\)/);
    expect(fn).toMatch(/user_obra_ids\(\)/);
    expect(fn).toMatch(/user_usina_ids\(\)/);
    expect(sql).toMatch(/revoke all on function public\.fn_descarga_peso_t\(uuid\) from public, anon/i);
    expect(sql).toMatch(/grant execute on function public\.fn_descarga_peso_t\(uuid\) to authenticated, service_role/i);
  });

  it("não cria tabela aplicação x carga nem mexe em aplicacao_cbuq.lote_id", () => {
    expect(sql).not.toMatch(/create table/i);
    expect(sql).not.toMatch(/alter table/i);
    expect(sql).not.toMatch(/drop column/i);
  });
});
