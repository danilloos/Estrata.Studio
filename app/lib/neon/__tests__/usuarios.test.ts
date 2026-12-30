import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  ordem: [] as { texto: string; values: unknown[] }[],
  comecou: 0,
  terminou: 0,
  /** SQLSTATE que a função de regra do banco devolve nesta rodada (null = passa). */
  erroDaRegra: null as string | null,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => {
    const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const texto = strings.join("?");
      m.ordem.push({ texto, values });
      if (m.erroDaRegra && texto.includes("exigir_outro_administrador_que_entra")) {
        throw Object.assign(new Error("pg"), { code: m.erroDaRegra });
      }
      return [];
    };
    sql.begin = async (fn: (tx: typeof sql) => Promise<void>) => {
      m.comecou++;
      await fn(sql);
      m.terminou++;
    };
    return sql;
  },
}));

import { definirBloqueio, emitirTokenSenha } from "../usuarios";

beforeEach(() => {
  m.ordem.length = 0;
  m.comecou = 0;
  m.terminou = 0;
  m.erroDaRegra = null;
});

describe("emitirTokenSenha (T-273 S-79/S-88, DECISÃO-107)", () => {
  it("numa transação: apaga os links de senha anteriores do usuário e só então insere o novo", async () => {
    const token = await emitirTokenSenha("u1", 24);

    expect(m.comecou).toBe(1);
    expect(m.terminou).toBe(1);
    expect(m.ordem).toHaveLength(2);
    const [del, ins] = m.ordem;
    expect(del.texto).toMatch(/delete from neon_auth\.verification/);
    expect(del.texto).toMatch(/like/);
    expect(del.values).toEqual(["u1", "reset-password:%"]);
    expect(ins.texto).toMatch(/insert into neon_auth\.verification/);
    expect(ins.values).toContain(`reset-password:${token}`);
    expect(ins.values).toContain("u1");
    expect(ins.values).toContain(24);
  });

  it("cada emissão gera token diferente", async () => {
    expect(await emitirTokenSenha("u1", 1)).not.toBe(await emitirTokenSenha("u1", 1));
  });
});

describe("definirBloqueio — regra única do último administrador (0195)", () => {
  it("bloquear: a regra do banco roda PRIMEIRO, na mesma transação, e só então bloqueia e apaga as sessões", async () => {
    await definirBloqueio("u1", true);

    expect(m.comecou).toBe(1);
    expect(m.ordem).toHaveLength(3);
    const [regra, ban, sessoes] = m.ordem;
    expect(regra.texto).toContain("public.exigir_outro_administrador_que_entra(");
    expect(regra.values).toEqual(["u1"]);
    expect(ban.texto).toMatch(/update neon_auth\."user" set banned/);
    expect(ban.values).toContain(true);
    expect(sessoes.texto).toMatch(/delete from neon_auth\.session/);
  });

  it("o aplicativo não repete a consulta nem a trava (nenhum select em app_user, nenhum advisory lock aqui)", async () => {
    await definirBloqueio("u1", true);
    const tudo = m.ordem.map((q) => q.texto).join("\n");
    expect(tudo).not.toMatch(/pg_advisory_xact_lock|from public\.app_user|administrador_pode_entrar/);
  });

  it("liberar não confere nada: só tira o bloqueio", async () => {
    await definirBloqueio("u1", false);
    expect(m.ordem).toHaveLength(1);
    expect(m.ordem[0].texto).toMatch(/update neon_auth\."user" set banned/);
    expect(m.ordem[0].values).toContain(false);
  });

  it("último administrador que entra (22023): recusa com codigo ultimo_admin_que_entra e NADA é bloqueado", async () => {
    m.erroDaRegra = "22023";
    const err = await definirBloqueio("u1", true).catch((e: unknown) => e);
    expect((err as { codigo?: string }).codigo).toBe("ultimo_admin_que_entra");
    expect(m.ordem).toHaveLength(1);
    expect(m.terminou).toBe(0);
  });

  it("dados do login ilegíveis (55000): recusa com codigo login_indisponivel e nada é bloqueado", async () => {
    m.erroDaRegra = "55000";
    const err = await definirBloqueio("u1", true).catch((e: unknown) => e);
    expect((err as { codigo?: string }).codigo).toBe("login_indisponivel");
    expect(m.ordem).toHaveLength(1);
  });
});
