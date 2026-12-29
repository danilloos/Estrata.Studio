/**
 * Evento de acesso na trilha (0181, fechado pela 0193): `registrar_evento_acesso_app` grava o evento e SÓ o aplicativo a
 * executa. O teste lê a migration e o código do app para a lista de eventos, os rótulos e a tela não se separarem sem alguém
 * notar. O comportamento (quem pode, quem é recusado, o que se grava, quem lê, chamada direta recusada) é provado em banco
 * na suíte de acesso (casos C725 a C734, C762 a C765 e C850 a C852 de db/tests/rls_isolation_test.sql).
 *
 * Os eventos de vínculo de projeto e de administrador do cliente NÃO passam por esta função: nascem DENTRO das funções
 * atômicas `definir_vinculo_projeto` (0190) e `definir_administrador_cliente` (0191, 0194), na mesma transação da mudança. O
 * segundo bloco confere, no texto das migrations, que a lista deles é a do app e que a função genérica não os conhece.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MIGRATIONS_DIR } from "./base_sql";
import { EVENTOS_ACESSO, EVENTOS_ATOMICOS, EVENTO_ACESSO_LABEL, descreverEvento } from "@/lib/admin/schema";

const sql = readFileSync(join(MIGRATIONS_DIR, "0193_evento_acesso_so_aplicativo.sql"), "utf8");
const corpo = /create function public\.registrar_evento_acesso_app[\s\S]*?\$\$;/i.exec(sql)?.[0] ?? "";

describe("registrar_evento_acesso_app (0193)", () => {
  it("é security definer com search_path fixo e NINGUÉM de fora a executa (só o dono do banco, isto é, o aplicativo)", () => {
    expect(corpo).toMatch(/security definer/i);
    expect(corpo).toMatch(/set search_path to 'public'/i);
    expect(sql).toMatch(/revoke all on function public\.registrar_evento_acesso_app\(uuid, uuid, uuid, text, text\) from public, anon, authenticated/i);
    expect(sql).not.toMatch(/grant execute/i);
  });

  it("a função antiga, executável por authenticated, é apagada", () => {
    expect(sql).toMatch(/drop function if exists public\.registrar_evento_acesso\(uuid, text, text\)/i);
  });

  it("recebe autor e cliente (a action os tira da sessão conferida) e grava o autor na linha", () => {
    expect(corpo).toMatch(/\(p_autor uuid, p_cliente uuid, p_alvo uuid, p_evento text, p_justificativa text default null\)/);
    expect(corpo).not.toContain("auth.uid()");
    expect(corpo).toMatch(/insert into public\.auditoria \(tenant_id, user_id, acao, entidade_tipo, entidade_id, depois\)\s*values \(p_cliente, p_autor, 'EVENTO', 'app_user', p_alvo,/);
  });

  it("confere por dentro: autor administrador do cliente (ou da plataforma com assunção), cliente do alvo, conta cancelada e escalada", () => {
    expect(corpo).toMatch(/v_autor\.cancelada_em is not null/);
    expect(corpo).toMatch(/v_autor\.is_tenant_admin or v_plataforma/);
    expect(corpo).toMatch(/platform_assuncao/);
    expect(corpo).toMatch(/v_alvo\.tenant_id is distinct from p_cliente/);
    expect(corpo).toMatch(/v_alvo\.cancelada_em is not null/);
    expect(corpo).toMatch(/not v_plataforma and exists \(select 1 from public\.platform_admin pa where pa\.id = p_alvo\)/);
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

describe("funções atômicas de vínculo, de administrador (0190 e 0191) e do laboratório do usuário (0245)", () => {
  const sql0190 = readFileSync(join(MIGRATIONS_DIR, "0190_vinculo_projeto_atomico.sql"), "utf8");
  const sql0191 = readFileSync(join(MIGRATIONS_DIR, "0191_administrador_atomico.sql"), "utf8");
  const sql0245 = readFileSync(join(MIGRATIONS_DIR, "0245_testemunho_recebimento_laboratorio.sql"), "utf8");
  const f0245 = /create function public\.definir_laboratorio_usuario[\s\S]*?\$\$;/i.exec(sql0245)?.[0] ?? "";
  const f0190 = /create function public\.definir_vinculo_projeto[\s\S]*?\$\$;/i.exec(sql0190)?.[0] ?? "";
  const f0191 = /create function public\.definir_administrador_cliente[\s\S]*?\$\$;/i.exec(sql0191)?.[0] ?? "";

  it("a lista de tipos gravados por elas é a do app (EVENTOS_ATOMICOS), e todo tipo tem rótulo", () => {
    const tipos = [...(f0190 + f0191 + f0245).matchAll(/(?:v_tipo := |'evento', )'([a-z_]+)'/g)].map((m) => m[1]);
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

  it("papéis do vínculo conferidos contra o enum, projeto do cliente de quem chama", () => {
    expect(f0190).toContain("enum_range(null::public.user_role)");
    expect(f0190).toMatch(/p\.tenant_id = v_tenant/);
  });

  it("a porta lateral fica fechada: sem escrita direta de authenticated em projeto_membership e sem inserir ou apagar app_user", () => {
    expect(sql0190).toMatch(/revoke insert, update, delete on table public\.projeto_membership from authenticated/i);
    expect(sql0191).toMatch(/revoke insert, delete on table public\.app_user from authenticated/i);
  });

  it("nenhum e-mail nem token vai para o evento", () => {
    for (const f of [f0190, f0191, f0245]) expect(f).not.toMatch(/\btoken\b|\bverification\b|\bemail\b/i);
  });
});

describe("último administrador que consegue entrar (0194)", () => {
  const sql0194 = readFileSync(join(MIGRATIONS_DIR, "0194_ultimo_administrador_ativo.sql"), "utf8");
  const f = /create or replace function public\.definir_administrador_cliente[\s\S]*?\$\$;/i.exec(sql0194)?.[0] ?? "";
  const aux = /create function public\.administrador_pode_entrar[\s\S]*?\$\$;/i.exec(sql0194)?.[0] ?? "";

  it("a função segue com 2 argumentos (nenhuma lista de ids vinda de fora) e com a mesma trava por cliente", () => {
    expect(f).toMatch(/definir_administrador_cliente\(p_alvo uuid, p_administrador boolean\)/);
    expect(f).not.toMatch(/p_aptos|uuid\[\]/);
    expect(f).toMatch(/pg_advisory_xact_lock\(hashtextextended\('administrador:' \|\| v_tenant::text, 0\)\)/);
    expect(f).toContain("for update");
    expect(sql0194).not.toMatch(/grant execute/i);
  });

  it("só conta outro administrador que entra, e sem o serviço de login recusa (55000) em vez de deixar passar", () => {
    expect(f).toMatch(/o\.is_tenant_admin and o\.cancelada_em is null and o\.id <> p_alvo\s+and public\.administrador_pode_entrar\(o\.id\)/);
    expect(f).toContain("errcode = '55000'");
    expect(f).toContain("o cliente ficaria sem administrador ativo");
  });

  it("o auxiliar lê neon_auth (não bloqueada, com senha ou sessão) e ninguém de fora o executa", () => {
    expect(aux).toMatch(/neon_auth\."user"/);
    expect(aux).toMatch(/banned, false\) = false/);
    expect(aux).toMatch(/a\.password is not null/);
    expect(aux).toMatch(/neon_auth\.session/);
    expect(sql0194).toMatch(/revoke all on function public\.administrador_pode_entrar\(uuid\) from public, anon, authenticated/i);
  });
});

describe("regra única do último administrador (0195)", () => {
  const sql0195 = readFileSync(join(MIGRATIONS_DIR, "0195_ultimo_administrador_regra_unica.sql"), "utf8");
  const exigir = /create function public\.exigir_outro_administrador_que_entra[\s\S]*?\$\$;/i.exec(sql0195)?.[0] ?? "";
  const resta = /create function public\.resta_administrador_que_entra[\s\S]*?\$\$;/i.exec(sql0195)?.[0] ?? "";
  const definir = /create or replace function public\.definir_administrador_cliente[\s\S]*?\$\$;/i.exec(sql0195)?.[0] ?? "";

  it("a consulta 'sobra outro administrador que entra' existe UMA vez só, em resta_administrador_que_entra", () => {
    expect(resta).toMatch(/o\.is_tenant_admin and o\.cancelada_em is null and o\.id <> p_excluir\s+and public\.administrador_pode_entrar\(o\.id\)/);
    expect(resta).toContain("errcode = '55000'");
    expect(exigir).not.toMatch(/administrador_pode_entrar/);
    expect(definir).not.toMatch(/administrador_pode_entrar/);
  });

  it("a regra e a trava moram juntas: trava por cliente ANTES de ler a marca do alvo, mesma chave de 0191/0194", () => {
    expect(exigir).toMatch(/pg_advisory_xact_lock\(hashtextextended\('administrador:' \|\| v_tenant::text, 0\)\)/);
    expect(exigir.indexOf("pg_advisory_xact_lock")).toBeLessThan(exigir.indexOf("is_tenant_admin and u.cancelada_em is null"));
    expect(exigir).toContain("errcode = '22023'");
    expect(exigir).toContain("o cliente ficaria sem administrador ativo");
  });

  it("quem não é administrador passa SEM ler o login (cancelar conta comum não depende do serviço de login)", () => {
    expect(exigir.indexOf("if not coalesce(v_admin, false)")).toBeGreaterThan(-1);
    expect(exigir.indexOf("if not coalesce(v_admin, false)")).toBeLessThan(exigir.indexOf("resta_administrador_que_entra(v_tenant"));
  });

  it("rebaixar chama a regra compartilhada, com a mesma assinatura de 2 argumentos e a mesma trava", () => {
    expect(definir).toMatch(/definir_administrador_cliente\(p_alvo uuid, p_administrador boolean\)/);
    expect(definir).toContain("perform public.exigir_outro_administrador_que_entra(p_alvo)");
    expect(definir).toMatch(/pg_advisory_xact_lock\(hashtextextended\('administrador:' \|\| v_tenant::text, 0\)\)/);
    expect(definir).not.toMatch(/p_aptos|uuid\[\]/);
  });

  it("as duas funções novas são internas: ninguém de fora as executa", () => {
    expect(sql0195).toMatch(/revoke all on function public\.resta_administrador_que_entra\(uuid, uuid\) from public, anon, authenticated/i);
    expect(sql0195).toMatch(/revoke all on function public\.exigir_outro_administrador_que_entra\(uuid\) from public, anon, authenticated/i);
    expect(sql0195).not.toMatch(/grant execute/i);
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

  it("evento 'não concluído' tem rótulo próprio", () => {
    expect(descreverEvento({ evento: "bloqueio_nao_concluido", alvo_nome: "Maria" }).titulo).toBe("Bloqueio do usuário pedido, mas não concluído");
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

describe("bloquear exige motivo também no banco (0196, DECISÃO-222)", () => {
  const sql0196 = readFileSync(join(MIGRATIONS_DIR, "0196_bloqueio_exige_motivo.sql"), "utf8");
  const corpo0196 = /create or replace function public\.registrar_evento_acesso_app[\s\S]*?\$\$;/i.exec(sql0196)?.[0] ?? "";

  it("recria a MESMA função (mesma assinatura, mesma lista de tipos do app, só o aplicativo executa)", () => {
    expect(corpo0196).toMatch(/\(p_autor uuid, p_cliente uuid, p_alvo uuid, p_evento text, p_justificativa text default null\)/);
    expect(corpo0196).toMatch(/security definer/i);
    const lista = /v_eventos constant text\[\] := array\[([^\]]*)\]/.exec(corpo0196)?.[1] ?? "";
    expect([...lista.matchAll(/'([^']+)'/g)].map((m) => m[1])).toEqual([...EVENTOS_ACESSO]);
    expect(sql0196).toMatch(/revoke all on function public\.registrar_evento_acesso_app\(uuid, uuid, uuid, text, text\) from public, anon, authenticated/i);
    expect(sql0196).not.toMatch(/grant execute/i);
  });

  it("recusa usuario_bloqueado sem motivo com 22023, DEPOIS das conferências de quem pode (42501 continua primeiro)", () => {
    expect(corpo0196).toMatch(/p_evento = 'usuario_bloqueado' and v_just is null/);
    expect(corpo0196).toMatch(/errcode = '22023'/);
    expect(corpo0196.indexOf("v_just is null")).toBeGreaterThan(corpo0196.indexOf("v_alvo.cancelada_em is not null"));
  });

  it("só o bloqueio exige: liberar e os eventos 'não concluído' seguem sem motivo", () => {
    expect(corpo0196).not.toMatch(/usuario_desbloqueado' and v_just/);
    expect(corpo0196).not.toMatch(/nao_concluid[oa]' and v_just/);
  });
});
