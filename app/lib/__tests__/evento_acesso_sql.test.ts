/**
 * Evento de acesso na trilha (0181): `registrar_evento_acesso` é a autorização no banco e o registro. O teste lê a
 * migration e o código do app para a lista de eventos, os rótulos e a tela não se separarem sem alguém notar.
 * O comportamento (quem pode, quem é recusado, o que se grava, quem lê) é provado em banco na suíte de acesso
 * (casos C725 a C734 de db/tests/rls_isolation_test.sql).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR } from "./base_sql";
import { EVENTOS_ACESSO, EVENTO_ACESSO_LABEL, descreverEvento } from "@/lib/admin/schema";

// A função é redefinida a cada tipo novo de evento (0181, depois 0186...): vale a ÚLTIMA migration que a define.
const arquivos = readdirSync(MIGRATIONS_DIR)
  .filter((f) => f.endsWith(".sql") && /create or replace function public\.registrar_evento_acesso/i.test(readFileSync(join(MIGRATIONS_DIR, f), "utf8")))
  .sort();
const sql = readFileSync(join(MIGRATIONS_DIR, arquivos[arquivos.length - 1]), "utf8");
// Os privilégios (revoke/grant) ficam na 0181 e sobrevivem ao `create or replace`.
const sql0181 = readFileSync(join(MIGRATIONS_DIR, "0181_evento_acesso.sql"), "utf8");
const sql0190 = readFileSync(join(MIGRATIONS_DIR, "0190_evento_acesso_vinculo_projeto.sql"), "utf8");
const corpo = /create or replace function public\.registrar_evento_acesso[\s\S]*?\$\$;/i.exec(sql)?.[0] ?? "";

describe("registrar_evento_acesso (0181)", () => {
  it("é security definer com search_path fixo, só para authenticated", () => {
    expect(corpo).toMatch(/security definer/i);
    expect(corpo).toMatch(/set search_path to 'public'/i);
    expect(sql0181).toMatch(/revoke all on function public\.registrar_evento_acesso\(uuid, text, text\) from public, anon/i);
    expect(sql0181).toMatch(/grant execute on function public\.registrar_evento_acesso\(uuid, text, text\) to authenticated/i);
  });

  it("não recebe autor nem cliente: os dois saem da sessão e do alvo", () => {
    // 0190: três parâmetros TIPADOS de vínculo (projeto, papel, papel anterior); nenhum autor, nenhum cliente, nenhum texto livre novo.
    expect(corpo).toMatch(/\(\s*p_alvo uuid,\s*p_evento text,\s*p_justificativa text default null,\s*p_projeto uuid default null,\s*p_papel text default null,\s*p_papel_antes text default null\)/);
    expect(corpo).not.toMatch(/\bp_(autor|user|tenant)\b/i);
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

  it("dados de vínculo: papéis conferidos contra o enum, projeto do cliente de quem chama, vínculo atual conferido", () => {
    expect(corpo).toContain("enum_range(null::public.user_role)");
    expect(corpo).toMatch(/p\.tenant_id = v_tenant/);
    expect(corpo).toMatch(/from public\.projeto_membership pm where pm\.user_id = p_alvo and pm\.projeto_id = p_projeto/);
    expect(corpo).toContain("este tipo de evento não aceita dados de vínculo");
    // A troca de assinatura (3 → 6 argumentos) e os privilégios novos estão na 0190; a 0191 só redefine o corpo.
    expect(sql0190).toMatch(/drop function if exists public\.registrar_evento_acesso\(uuid, text, text\)/);
    expect(sql0190).toMatch(/revoke all on function public\.registrar_evento_acesso\(uuid, text, text, uuid, text, text\) from public, anon/);
  });

  it("administrador do cliente (0191): o banco confere o estado e não deixa o cliente sem administrador ativo", () => {
    expect(corpo).toContain("'administrador_promovido'");
    expect(corpo).toContain("'administrador_rebaixado'");
    expect(corpo).toContain("o usuário já é administrador do cliente");
    expect(corpo).toContain("o usuário não é administrador do cliente");
    expect(corpo).toContain("o cliente ficaria sem administrador ativo");
    expect(corpo).toMatch(/o\.is_tenant_admin and o\.cancelada_em is null and o\.id <> p_alvo/);
  });

  it("grava só evento, alvo_nome e justificativa (nada de token, link ou e-mail) e não mexe em outras linhas da trilha", () => {
    expect(corpo).toMatch(/jsonb_build_object\('evento', p_evento, 'alvo_nome', v_alvo\.nome, 'justificativa', v_just\)/);
    expect(corpo).not.toMatch(/\btoken\b|\bverification\b/i);
    expect(sql).not.toMatch(/\b(delete\s+from|update|truncate)\s+public\.auditoria\b/i);
    expect(sql).not.toMatch(/create\s+policy/i);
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
