/**
 * Evento de acesso na trilha (0181): `registrar_evento_acesso` é a autorização no banco e o registro. O teste lê a
 * migration e o código do app para a lista de eventos, os rótulos e a tela não se separarem sem alguém notar.
 * O comportamento (quem pode, quem é recusado, o que se grava, quem lê) é provado em banco na suíte de acesso
 * (casos C725 a C734 de db/tests/rls_isolation_test.sql).
 *
 * Os eventos de vínculo de projeto e de administrador do cliente NÃO passam por esta função: nascem DENTRO das funções
 * atômicas `definir_vinculo_projeto` (0190) e `definir_administrador_cliente` (0191), na mesma transação da mudança. O
 * segundo bloco confere, no texto das migrations, que a lista deles é a do app e que a função genérica não os conhece.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR } from "./base_sql";
import { EVENTOS_ACESSO, EVENTOS_ATOMICOS, EVENTO_ACESSO_LABEL, descreverEvento } from "@/lib/admin/schema";

// A função é redefinida a cada tipo novo de evento (0181, depois 0186...): vale a ÚLTIMA migration que a define.
const arquivos = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql") && /create or replace function public\.registrar_evento_acesso/i.test(readFileSync(join(MIGRATIONS_DIR, f), "utf8")))
  .sort();
const sql = readFileSync(join(MIGRATIONS_DIR, arquivos[arquivos.length - 1]), "utf8");
// Os privilégios (revoke/grant) ficam na 0181 e sobrevivem ao `create or replace`.
const sql0181 = readFileSync(join(MIGRATIONS_DIR, "0181_evento_acesso.sql"), "utf8");
const corpo = /create or replace function public\.registrar_evento_acesso[\s\S]*?\$\$;/i.exec(sql)?.[0] ?? "";

describe("registrar_evento_acesso (0181)", () => {
  it("é security definer com search_path fixo, só para authenticated", () => {
    expect(corpo).toMatch(/security definer/i);
    expect(corpo).toMatch(/set search_path to 'public'/i);
    expect(sql0181).toMatch(/revoke all on function public\.registrar_evento_acesso\(uuid, text, text\) from public, anon/i);
    expect(sql0181).toMatch(/grant execute on function public\.registrar_evento_acesso\(uuid, text, text\) to authenticated/i);
  });

  it("não recebe autor nem cliente: os dois saem da sessão e do alvo", () => {
    expect(corpo).toMatch(/\(p_alvo uuid, p_evento text, p_justificativa text default null\)/);
    expect(corpo).toContain("v_uid uuid := auth.uid()");
    expect(corpo).toMatch(/insert into public\.auditoria \(tenant_id, user_id, acao, entidade_tipo, entidade_id, depois\)\s*values \(v_tenant, v_uid, 'EVENTO', 'app_user', p_alvo,/);
    expect(corpo).toContain("v_tenant := public.current_tenant_id()");
  });

  it("confere por dentro: administrador, cliente do alvo, conta cancelada e escalada para a plataforma", () => {
    expect(corpo).toContain("public.is_tenant_admin()");
    expect(corpo).toMatch(/v_alvo\.tenant_id is distinct from v_tenant/);
    expect(corpo).toMatch(/v_alvo\.cancelada_em is not null/);
    expect(corpo).toMatch(/not public\.is_platform_admin\(\)\s+and exists \(select 1 from public\.platform_admin pa where pa\.id = p_alvo\)/);
  });

  it("a lista de tipos de evento da função é a do app (EVENTOS_ACESSO), e todo tipo tem rótulo", () => {
    const lista = /v_eventos constant text\[\] := array\[([^\]]*)\]/.exec(corpo)?.[1] ?? "";
    const tipos = [...lista.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    expect(tipos).toEqual([...EVENTOS_ACESSO]);
    for (const t of EVENTOS_ACESSO) expect(EVENTO_ACESSO_LABEL[t]).toBeTruthy();
  });

  it("não conhece os eventos de vínculo nem de administrador: só as funções atômicas os gravam", () => {
    for (const t of EVENTOS_ATOMICOS) expect(corpo).not.toContain(`'${t}'`);
    expect(corpo).not.toMatch(/p_projeto|p_papel/);
  });

  it("grava só evento, alvo_nome e justificativa (nada de token, link ou e-mail) e não mexe em outras linhas da trilha", () => {
    expect(corpo).toMatch(/jsonb_build_object\('evento', p_evento, 'alvo_nome', v_alvo\.nome, 'justificativa', v_just\)/);
    expect(corpo).not.toMatch(/\btoken\b|\bverification\b/i);
    expect(sql).not.toMatch(/\b(delete\s+from|update|truncate)\s+public\.auditoria\b/i);
    expect(sql).not.toMatch(/create\s+policy/i);
  });
});

describe("funções atômicas de vínculo e de administrador (0190 e 0191)", () => {
  const sql0190 = readFileSync(join(MIGRATIONS_DIR, "0190_vinculo_projeto_atomico.sql"), "utf8");
  const sql0191 = readFileSync(join(MIGRATIONS_DIR, "0191_administrador_atomico.sql"), "utf8");
  const f0190 = /create function public\.definir_vinculo_projeto[\s\S]*?\$\$;/i.exec(sql0190)?.[0] ?? "";
  const f0191 = /create function public\.definir_administrador_cliente[\s\S]*?\$\$;/i.exec(sql0191)?.[0] ?? "";

  it("a lista de tipos gravados por elas é a do app (EVENTOS_ATOMICOS), e todo tipo tem rótulo", () => {
    const tipos = [...(f0190 + f0191).matchAll(/v_tipo := '([a-z_]+)'/g)].map((m) => m[1]);
    expect([...new Set(tipos)].sort()).toEqual([...EVENTOS_ATOMICOS].sort());
    for (const t of EVENTOS_ATOMICOS) expect(EVENTO_ACESSO_LABEL[t]).toBeTruthy();
  });

  it("são security definer com search_path fixo, só para authenticated, e NÃO têm parâmetro de justificativa", () => {
    for (const [f, sqlMigration, assinatura] of [
      [f0190, sql0190, "definir_vinculo_projeto\\(uuid, uuid, text\\)"],
      [f0191, sql0191, "definir_administrador_cliente\\(uuid, boolean\\)"],
    ] as const) {
      expect(f).toMatch(/security definer/i);
      expect(f).toMatch(/set search_path to 'public'/i);
      expect(f).not.toMatch(/justificativa/i);
      expect(sqlMigration).toMatch(new RegExp(`revoke all on function public\\.${assinatura} from public, anon`, "i"));
      expect(sqlMigration).toMatch(new RegExp(`grant execute on function public\\.${assinatura} to authenticated`, "i"));
    }
  });

  it("travam antes de ler o estado e gravam o evento depois da mudança, na mesma função", () => {
    expect(f0190).toMatch(/pg_advisory_xact_lock\(hashtextextended\(p_alvo::text \|\| ':' \|\| p_projeto::text, 0\)\)/);
    expect(f0191).toMatch(/pg_advisory_xact_lock\(hashtextextended\('administrador:' \|\| v_tenant::text, 0\)\)/);
    expect(f0191).toContain("for update");
    for (const f of [f0190, f0191]) {
      const iTrava = f.indexOf("pg_advisory_xact_lock");
      const iEvento = f.indexOf("insert into public.auditoria");
      expect(iTrava).toBeGreaterThan(-1);
      expect(iEvento).toBeGreaterThan(iTrava);
    }
  });

  it("papéis do vínculo conferidos contra o enum, projeto do cliente de quem chama, último administrador ativo protegido", () => {
    expect(f0190).toContain("enum_range(null::public.user_role)");
    expect(f0190).toMatch(/p\.tenant_id = v_tenant/);
    expect(f0191).toContain("o cliente ficaria sem administrador ativo");
    expect(f0191).toMatch(/o\.is_tenant_admin and o\.cancelada_em is null and o\.id <> p_alvo/);
  });

  it("a porta lateral fica fechada: sem escrita direta de authenticated em projeto_membership e sem inserir ou apagar app_user", () => {
    expect(sql0190).toMatch(/revoke insert, update, delete on table public\.projeto_membership from authenticated/i);
    expect(sql0191).toMatch(/revoke insert, delete on table public\.app_user from authenticated/i);
  });

  it("nenhum e-mail nem token vai para o evento", () => {
    for (const f of [f0190, f0191]) expect(f).not.toMatch(/\btoken\b|\bverification\b|\bemail\b/i);
  });
});

describe("descreverEvento (tela /admin/auditoria)", () => {
  it("evento conhecido: rótulo legível, nome do alvo e justificativa", () => {
    expect(descreverEvento({ evento: "link_senha_gerado", alvo_nome: "Maria", justificativa: "sem e-mail" })).toEqual({
      titulo: "Link de nova senha gerado",
      alvo: "Maria",
      justificativa: "sem e-mail",
    });
  });

  it("sem justificativa e sem nome: campos nulos", () => {
    expect(descreverEvento({ evento: "link_senha_gerado", alvo_nome: null, justificativa: null })).toEqual({
      titulo: "Link de nova senha gerado",
      alvo: null,
      justificativa: null,
    });
  });

  it("evento que o app não conhece (futuro) não quebra: mostra o código", () => {
    expect(descreverEvento({ evento: "outro_evento" }).titulo).toBe("outro_evento");
    expect(descreverEvento(null).titulo).toBe("Evento");
  });
});
