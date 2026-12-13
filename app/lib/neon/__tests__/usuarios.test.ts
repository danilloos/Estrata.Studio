import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  ordem: [] as { texto: string; values: unknown[] }[],
  comecou: 0,
  terminou: 0,
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => {
    const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
      m.ordem.push({ texto: strings.join("?"), values });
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

import { emitirTokenSenha } from "../usuarios";

beforeEach(() => {
  m.ordem.length = 0;
  m.comecou = 0;
  m.terminou = 0;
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
