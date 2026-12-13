import { describe, it, expect, vi, beforeEach } from "vitest";

let appUserResult: { data: unknown; error: unknown } = { data: [], error: null };

// §Migracao-Neon §3: o estado de Auth (bloqueio, último acesso, convite
// pendente) vem de `estadosDeAuth` em lib/neon/usuarios (SQL em neon_auth.*).
// O que estes testes guardam é o CRUZAMENTO com `app_user` e a degradação
// quando o Auth falha — não a leitura SQL em si (coberta na própria lib).
type Estado = {
  email: string | null;
  bloqueado: boolean;
  ultimoAcesso: string | null;
  convitePendente: boolean;
  conviteEnviadoEm: string | null;
};
let estados: Map<string, Estado> = new Map();
let authFalha = false;
let filtrosIs: [string, unknown][] = [];

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      from: (table: string) => {
        if (table !== "app_user") throw new Error(`tabela inesperada: ${table}`);
        // §Conta-Cancelamento §4: a listagem filtra `cancelada_em is null`.
        return {
          select: () => ({
            is: (col: string, val: unknown) => {
              filtrosIs.push([col, val]);
              return { order: () => Promise.resolve(appUserResult) };
            },
          }),
        };
      },
    }),
}));

vi.mock("@/lib/supabase-admin", () => ({
  createAdminClient: () => ({}),
}));

vi.mock("@/lib/neon/usuarios", () => ({
  estadosDeAuth: async (ids: string[]) => {
    if (authFalha) throw new Error("Neon Auth indisponível");
    return new Map([...estados].filter(([id]) => ids.includes(id)));
  },
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

import { listUsuarios } from "../queries";

const PENDENTE = "11111111-1111-1111-1111-111111111111";
const ATIVO = "22222222-2222-2222-2222-222222222222";
const BLOQUEADO = "33333333-3333-3333-3333-333333333333";

function appUser(id: string, nome: string) {
  return { id, nome, email: `${nome}@x.test`, is_tenant_admin: false, criado_em: "2026-09-01", projeto_membership: [] };
}

describe("listUsuarios — estado de convite (T-168 C3)", () => {
  beforeEach(() => {
    authFalha = false;
    filtrosIs = [];
    appUserResult = {
      data: [appUser(PENDENTE, "pendente"), appUser(ATIVO, "ativo"), appUser(BLOQUEADO, "bloqueado")],
      error: null,
    };
    estados = new Map<string, Estado>([
      // Pendente = nunca definiu senha nem entrou: sem último acesso mesmo que
      // exista sessão-fantasma — o módulo já zera isso.
      [
        PENDENTE,
        {
          email: "pendente@x.test",
          bloqueado: false,
          ultimoAcesso: null,
          convitePendente: true,
          conviteEnviadoEm: "2026-10-01T12:00:00Z",
        },
      ],
      [
        ATIVO,
        {
          email: "ativo@x.test",
          bloqueado: false,
          ultimoAcesso: "2026-09-20T10:00:00Z",
          convitePendente: false,
          conviteEnviadoEm: null,
        },
      ],
      [
        BLOQUEADO,
        {
          email: "bloqueado@x.test",
          bloqueado: true,
          ultimoAcesso: "2026-09-10T10:00:00Z",
          convitePendente: false,
          conviteEnviadoEm: null,
        },
      ],
    ]);
  });

  it("marca convite pendente com a data do último link e sem último acesso", async () => {
    const rows = await listUsuarios();
    const u = rows.find((r) => r.id === PENDENTE)!;
    expect(u.convite_pendente).toBe(true);
    expect(u.convite_enviado_em).toBe("2026-10-01T12:00:00Z");
    expect(u.ultimo_acesso).toBeNull();
    expect(u.bloqueado).toBe(false);
  });

  it("usuário ativo não é convite pendente e mantém o último acesso", async () => {
    const rows = await listUsuarios();
    const u = rows.find((r) => r.id === ATIVO)!;
    expect(u.convite_pendente).toBe(false);
    expect(u.convite_enviado_em).toBeNull();
    expect(u.ultimo_acesso).toBe("2026-09-20T10:00:00Z");
  });

  it("usuário bloqueado continua bloqueado e não pendente", async () => {
    const rows = await listUsuarios();
    const u = rows.find((r) => r.id === BLOQUEADO)!;
    expect(u.bloqueado).toBe(true);
    expect(u.convite_pendente).toBe(false);
  });

  it("usuário sem linha no Auth degrada para não pendente", async () => {
    estados = new Map();
    const rows = await listUsuarios();
    expect(rows.every((r) => r.convite_pendente === false && r.convite_enviado_em === null)).toBe(true);
  });

  it("não lista contas canceladas (§Conta-Cancelamento §4)", async () => {
    await listUsuarios();
    expect(filtrosIs).toEqual([["cancelada_em", null]]);
  });

  it("Auth indisponível degrada em vez de derrubar a listagem", async () => {
    authFalha = true;
    const rows = await listUsuarios();
    expect(rows).toHaveLength(3);
    expect(rows.every((r) => r.convite_pendente === false && r.bloqueado === false)).toBe(true);
  });
});
