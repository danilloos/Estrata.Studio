/**
 * Leitura da trilha `auditoria` (0179): a trilha guarda a linha inteira (antes/depois) de cada mudança. Só o
 * administrador do cliente e o da plataforma a leem inteira; os demais papéis leem o histórico de uma tarefa e
 * de um limite de aceitação que já enxergam (as duas telas que usam a trilha). Os testes leem a migration e
 * os arquivos do aplicativo, para a regra do banco e as telas não se separarem sem alguém notar.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR } from "./base_sql";

const POLITICA = /create policy so_admin_ou_historico_visivel on public\.auditoria\b[\s\S]*?;\s*$/im;
const APP = join(__dirname, "../..");

function migrationDaPolitica(): { arquivo: string; sql: string; politica: string } {
  const arquivos = readdirSync(MIGRATIONS_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort();
  for (const arquivo of arquivos) {
    const sql = readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8");
    const m = POLITICA.exec(sql);
    if (m) return { arquivo, sql, politica: m[0] };
  }
  throw new Error("Nenhuma migration cria a política so_admin_ou_historico_visivel em public.auditoria");
}

describe("auditoria: política de leitura", () => {
  it("é restritiva, só de leitura, para authenticated", () => {
    const { politica } = migrationDaPolitica();
    expect(politica).toMatch(/as restrictive for select to authenticated/i);
  });

  it("deixa passar o admin do cliente e o da plataforma, com a função avaliada uma vez por consulta", () => {
    const { politica } = migrationDaPolitica();
    expect(politica).toContain("(select public.is_tenant_admin())");
    expect(politica).toContain("(select public.is_platform_admin())");
    // os ramos de admin vêm antes das chamadas da função (o OR para no primeiro verdadeiro)
    expect(politica.indexOf("is_tenant_admin")).toBeLessThan(politica.indexOf("auditoria_ids_visiveis"));
    expect(politica.indexOf("is_platform_admin")).toBeLessThan(politica.indexOf("auditoria_ids_visiveis"));
  });

  it("os demais papéis só leem tarefa e limite_aceite, pela lista de ids que a RLS da própria tabela deixa ver", () => {
    const { politica, sql } = migrationDaPolitica();
    const tipos = [...politica.matchAll(/entidade_tipo\s*=\s*'([^']+)'/g)].map((m) => m[1]).sort();
    expect(tipos).toEqual(["fresagem_registro", "limite_aceite", "tarefa"]);
    expect(politica).toContain("entidade_id in (select public.auditoria_ids_visiveis('tarefa'))");
    expect(politica).toContain("entidade_id in (select public.auditoria_ids_visiveis('limite_aceite'))");
    // a função lê as tabelas com os direitos de quem chama (RLS vale) e não é embutida na consulta (custo fixo, sem JIT)
    const fn = /create or replace function public\.auditoria_ids_visiveis[\s\S]*?\$\$;/i.exec(sql)?.[0] ?? "";
    expect(fn).toMatch(/security invoker/i);
    expect(fn).not.toMatch(/security definer/i);
    expect(fn).toMatch(/set search_path/i);
    expect(fn).toMatch(/from public\.tarefa t/);
    expect(fn).toMatch(/from public\.limite_aceite l/);
    expect(fn).toMatch(/from public\.fresagem_registro f/);
    expect(politica).toContain("entidade_id in (select public.auditoria_ids_visiveis('fresagem_registro'))");
    expect(sql).toMatch(/revoke all on function public\.auditoria_ids_visiveis\(text\) from public, anon/i);
    expect(sql).toMatch(/grant execute on function public\.auditoria_ids_visiveis\(text\) to authenticated/i);
  });

  it("não mexe em linha da trilha nem nas políticas de sempre; vem depois da 0178", () => {
    const { arquivo, sql } = migrationDaPolitica();
    expect(arquivo > "0178_ensaio_ver_relatorios.sql").toBe(true);
    expect(sql).not.toMatch(/\b(delete\s+from|update|truncate|insert\s+into)\s+public\.auditoria\b/i);
    expect(sql).not.toMatch(/(drop|alter)\s+policy\s+(if exists\s+)?auditoria_select/i);
    expect(sql).not.toMatch(/\b(grant|revoke)\b[^;]*\bauditoria\b/i);
  });
});

describe("auditoria: as telas que leem a trilha como usuário comum continuam cobertas", () => {
  const lerApp = (rel: string) => readFileSync(join(APP, rel), "utf8");

  it("a linha do tempo da tarefa lê entidade_tipo 'tarefa'", () => {
    expect(lerApp("lib/tarefa/queries.ts")).toMatch(/from\("auditoria"\)[\s\S]*?\.eq\("entidade_tipo", "tarefa"\)/);
  });

  it("o histórico do limite de aceitação lê entidade_tipo 'limite_aceite'", () => {
    expect(lerApp("lib/limite_aceite/queries.ts")).toMatch(/from\("auditoria"\)[\s\S]*?\.eq\("entidade_tipo", "limite_aceite"\)/);
  });

  it("o painel de versões da fresagem lê entidade_tipo 'fresagem_registro' (único chamador de listVersoesRestauraveis)", () => {
    expect(lerApp("app/(operacao)/fresagem/[id]/page.tsx")).toContain('listVersoesRestauraveis("fresagem_registro"');
  });

  it("o resto das leituras da trilha é da área de administração (requireAdmin) ou só do restauro de versão", () => {
    // /admin/auditoria: layout (admin) exige administrador.
    expect(lerApp("app/(admin)/layout.tsx")).toContain("requireAdmin()");
    expect(lerApp("lib/admin/queries.ts")).toMatch(/export async function requireAdmin[\s\S]*?isTenantAdmin \|\| ctx\.isPlatformAdmin/);
  });
});
