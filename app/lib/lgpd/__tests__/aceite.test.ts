import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ENV_FIXTURE } from "@/lib/instalacao/__tests__/fixture";

const m = vi.hoisted(() => ({
  rows: [] as unknown[],
  throws: null as Error | null,
  calls: [] as { texto: string; values: unknown[] }[],
  rpc: { data: false as unknown, error: null as unknown, nomes: [] as string[], args: [] as unknown[][] },
  requireUser: vi.fn(),
}));

vi.mock("@/lib/supabase-admin", () => ({
  adminSql: () => async (strings: TemplateStringsArray, ...values: unknown[]) => {
    m.calls.push({ texto: strings.join("?"), values });
    if (m.throws) throw m.throws;
    return m.rows;
  },
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    rpc: async (nome: string, ...args: unknown[]) => (m.rpc.nomes.push(nome), m.rpc.args.push(args), { data: m.rpc.data, error: m.rpc.error }),
  }),
}));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/auth", () => ({ requireUser: m.requireUser }));

import { gravarAceiteTermos, usuarioAceitouVigente } from "../aceite";
import { aceitarTermosAction } from "../actions";
import { TERMOS_VERSAO } from "../termos";

afterEach(() => vi.unstubAllEnvs());

/** Instalação com operador configurado (as variáveis `INSTALACAO_*` do fixture). */
function configurarOperador() {
  for (const [k, v] of Object.entries(ENV_FIXTURE)) vi.stubEnv(k, v);
}

beforeEach(() => {
  configurarOperador();
  m.rows = [{ id: "a1" }];
  m.throws = null;
  m.calls.length = 0;
  m.rpc = { data: false, error: null, nomes: [], args: [] };
  m.requireUser.mockReset().mockResolvedValue({ id: "u1" });
});

describe("gravarAceiteTermos", () => {
  it("grava o usuário, a versão vigente e a declaração 18+ (idempotente)", async () => {
    expect(await gravarAceiteTermos("u1")).toBe(true);
    expect(m.calls[0].texto).toMatch(/insert into public\.aceite_termos/);
    expect(m.calls[0].texto).toMatch(/on conflict \(user_id, tenant_id, politica_versao\)/);
    // T-269: grava o cliente e a versão da política vigente DO CLIENTE (0 = modelo padrão)
    expect(m.calls[0].texto).toMatch(/max\(p\.versao\) from public\.tenant_politica_privacidade p where p\.tenant_id = u\.tenant_id/);
    expect(m.calls[0].values).toEqual([TERMOS_VERSAO, "u1"]);
    expect(m.calls[0].texto).toMatch(/u\.tenant_id, u\.id/);
  });

  it("usuário sem linha em app_user ou erro do banco: false", async () => {
    m.rows = [];
    expect(await gravarAceiteTermos("u1")).toBe(false);
    m.throws = new Error("boom");
    expect(await gravarAceiteTermos("u1")).toBe(false);
  });
});

describe("usuarioAceitouVigente", () => {
  it("pergunta ao banco se o usuário aceitou a política vigente do cliente dele", async () => {
    m.rpc.data = true;
    expect(await usuarioAceitouVigente("u1")).toBe(true);
    expect(m.rpc.nomes).toEqual(["usuario_aceitou_politica_vigente"]);
  });

  it("a pergunta não leva TERMOS_VERSAO: subir a versão dos textos não reabre o aceite de ninguém", async () => {
    await usuarioAceitouVigente("u1");
    expect(m.rpc.args).toEqual([[]]);
    expect(JSON.stringify(m.rpc.args)).not.toContain(TERMOS_VERSAO);
  });

  it("sem aceite da versão: false; falha de leitura não tranca o app", async () => {
    expect(await usuarioAceitouVigente("u1")).toBe(false);
    m.rpc.error = { message: "function does not exist" };
    expect(await usuarioAceitouVigente("u1")).toBe(true);
  });
});

describe("sem operador configurado: o aceite é recusado no servidor", () => {
  beforeEach(() => {
    for (const k of Object.keys(ENV_FIXTURE)) vi.stubEnv(k, "");
  });

  it("gravarAceiteTermos não escreve nada e devolve false", async () => {
    expect(await gravarAceiteTermos("u1")).toBe(false);
    expect(m.calls).toHaveLength(0);
  });

  it("aceitarTermosAction recusa com mensagem clara, mesmo com as duas caixas", async () => {
    const r = await aceitarTermosAction({ politica: true, maior18: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/operador/i);
    expect(m.calls).toHaveLength(0);
  });
});

describe("aceitarTermosAction (usuário que já tem conta)", () => {
  it("recusa sem as duas caixas, sem gravar", async () => {
    for (const a of [{ politica: true, maior18: false }, { politica: false, maior18: true }]) {
      expect((await aceitarTermosAction(a)).ok).toBe(false);
    }
    expect(m.calls).toHaveLength(0);
  });

  it("com as duas caixas grava o aceite do usuário da sessão", async () => {
    expect(await aceitarTermosAction({ politica: true, maior18: true })).toEqual({ ok: true });
    expect(m.calls[0].values).toEqual([TERMOS_VERSAO, "u1"]);
  });

  it("falha na gravação devolve erro", async () => {
    m.rows = [];
    expect((await aceitarTermosAction({ politica: true, maior18: true })).ok).toBe(false);
  });
});
