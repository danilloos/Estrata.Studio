import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";

/**
 * SPECS-Pavicycle.studio.md §Conta-Cancelamento §6: convite para e-mail de
 * conta cancelada é recusado (evita segunda identidade e histórico partido).
 * Sem `CONTA_EMAIL_PEPPER` o convite segue como sempre — segredo opcional
 * ausente não trava a operação do admin; só um aviso sem PII no log.
 */

const TENANT_ID = "11111111-1111-1111-1111-111111111111";
const ADMIN_ID = "22222222-2222-2222-2222-222222222222";
const NOVO_ID = "33333333-3333-3333-3333-333333333333";
const PROJETO = "44444444-4444-4444-4444-444444444444";
const PEPPER = "pepper-teste";

const m = vi.hoisted(() => ({
  criarUsuario: vi.fn(),
  emitirTokenSenha: vi.fn(),
  upsert: vi.fn(),
  contaCanceladaPorHmac: vi.fn(),
  notificarConvite: vi.fn(),
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

function chain(resolve: (filtros: Record<string, unknown>) => unknown) {
  const filtros: Record<string, unknown> = {};
  const c = {
    eq: (col: string, val: unknown) => {
      filtros[col] = val;
      return c;
    },
    maybeSingle: () => Promise.resolve({ data: resolve(filtros), error: null }),
  };
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      auth: { getUser: () => Promise.resolve({ data: { user: { id: ADMIN_ID } } }) },
      // 0190: o vínculo do convite vai pela função atômica do banco; as demais funções de permissão seguem respondendo "não".
      rpc: (nome: string) =>
        Promise.resolve(
          nome === "definir_vinculo_projeto"
            ? { data: [{ mudou: true, tipo: "vinculo_projeto_incluido", papel_antes: null, papel_novo: "operador", alvo_nome: "Pessoa", projeto_nome: "Projeto" }], error: null }
            : { data: false, error: null }
        ),
      from: (table: string) => ({
        select: () => {
          if (table === "app_user") return chain(() => ({ is_tenant_admin: true }));
          if (table === "tenant") return chain(() => ({ id: TENANT_ID, nome: "Cliente X" }));
          if (table === "projeto") return chain(() => ({ id: PROJETO, nome: "Concessão" }));
          throw new Error(`tabela inesperada: ${table}`);
        },
      }),
    }),
}));
vi.mock("@/lib/neon/usuarios", () => ({
  CONVITE_TTL_HORAS: 24,
  criarUsuario: m.criarUsuario,
  emitirTokenSenha: m.emitirTokenSenha,
  definirBloqueio: vi.fn(),
  estadosDeAuth: vi.fn().mockResolvedValue(new Map()),
  removerUsuario: vi.fn(),
}));
vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({ from: () => ({ upsert: m.upsert }) }),
}));
vi.mock("@/lib/conta/identidade", () => ({ contaCanceladaPorHmac: m.contaCanceladaPorHmac }));
vi.mock("@/lib/notifications/templates", () => ({
  notificarConvite: m.notificarConvite,
  notificarAcessoCancelado: vi.fn(),
  notificarObraAtribuida: vi.fn(),
  notificarPerfilAlterado: vi.fn(),
}));
vi.mock("@/lib/logger", () => ({ logger: m.logger }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { convidarUsuarioAction } from "../usuario/actions";

const EMAIL = "volta@cliente.com";
const CONVITE = { email: EMAIL, nome: "Pessoa", projeto_id: PROJETO, role: "operador" };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CONTA_EMAIL_PEPPER", PEPPER);
  m.criarUsuario.mockResolvedValue({ ok: true, userId: NOVO_ID });
  m.emitirTokenSenha.mockResolvedValue("tok");
  m.upsert.mockResolvedValue({ error: null });
  m.contaCanceladaPorHmac.mockResolvedValue(null);
});
afterEach(() => vi.unstubAllEnvs());

describe("convidarUsuarioAction — e-mail de conta cancelada (§Conta-Cancelamento §6)", () => {
  it("HMAC bate em conta_cancelada: recusa sem criar identidade", async () => {
    m.contaCanceladaPorHmac.mockResolvedValue({ userId: "cancelado" });

    const r = await convidarUsuarioAction({ ...CONVITE, email: " Volta@Cliente.com " });

    expect(r).toEqual({
      ok: false,
      error:
        "Este e-mail pertence a uma conta cancelada. A pessoa pode restaurá-la em 'Restaurar conta' na tela de login.",
    });
    expect(m.contaCanceladaPorHmac).toHaveBeenCalledWith(
      createHmac("sha256", PEPPER).update(EMAIL).digest("hex")
    );
    expect(m.criarUsuario).not.toHaveBeenCalled();
    expect(m.notificarConvite).not.toHaveBeenCalled();
  });

  it("e-mail sem conta cancelada: convite segue", async () => {
    const r = await convidarUsuarioAction(CONVITE);

    expect(r.ok).toBe(true);
    expect(m.criarUsuario).toHaveBeenCalled();
  });

  it("sem pepper: convite segue, aviso no log sem o e-mail", async () => {
    vi.stubEnv("CONTA_EMAIL_PEPPER", "");

    const r = await convidarUsuarioAction(CONVITE);

    expect(r.ok).toBe(true);
    expect(m.contaCanceladaPorHmac).not.toHaveBeenCalled();
    expect(m.criarUsuario).toHaveBeenCalled();
    const log = JSON.stringify(m.logger.warn.mock.calls);
    expect(log).toContain("CONTA_EMAIL_PEPPER");
    expect(log).not.toContain(EMAIL);
  });
});
