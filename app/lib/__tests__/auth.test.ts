import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

/**
 * Testes de listAccessibleObras — T-11.4 (c) + T-O0.
 *
 * Foco: o fallback sem membership direta não deve rotular role:"admin"
 * hardcoded. Antes: qualquer usuário que enxergasse projetos via RLS
 * ganhava role admin. Agora: checa app_user.is_tenant_admin antes.
 *
 * T-O0: função renomeada de listAccessibleProjects → listAccessibleObras.
 * Agora consulta `obra` (nível novo entre projeto e lançamentos) com JOIN
 * em `projeto` (concessão). Retorna ObraSummary com projeto_id +
 * projeto_nome + projeto_codigo (denormalizado para UI).
 */

// ----------------------------------------------------------------------------
// Mocks
// ----------------------------------------------------------------------------

const getUserMock = vi.fn();

type QueryResult = { data: unknown; error: unknown };

/**
 * Builder thenable recursivo — cada método terminal retorna outro builder
 * idêntico, e o objeto é thenable (`await` resolve para `{ data, error }`).
 * Suporta qualquer profundidade de chain: `.select().eq().in().is().maybeSingle()`.
 */
function makeChain(result: QueryResult): QueryResult & {
  eq: () => ReturnType<typeof makeChain>;
  in: () => ReturnType<typeof makeChain>;
  is: () => ReturnType<typeof makeChain>;
  maybeSingle: () => ReturnType<typeof makeChain>;
  then: <R>(onFulfilled: (v: QueryResult) => R | PromiseLike<R>) => Promise<R>;
} {
  return {
    data: result.data,
    error: result.error,
    eq: () => makeChain(result),
    in: () => makeChain(result),
    is: () => makeChain(result),
    maybeSingle: () => makeChain(result),
    then: (onFulfilled) => Promise.resolve(result).then(onFulfilled),
  };
}

const rpcMock = vi.fn();

function buildSupabase(fromResults: Record<string, QueryResult>) {
  return {
    auth: {
      getUser: () => getUserMock(),
    },
    from: (table: string) => ({
      select: () => makeChain(fromResults[table] ?? { data: null, error: null }),
    }),
    // T-209: o papel de admin vem de `is_tenant_admin()`; o flag que estes
    // testes montam em `app_user` vira a resposta da RPC.
    rpc: (fn: string, args: unknown) =>
      fn === "is_tenant_admin"
        ? Promise.resolve({
            data: Boolean(
              (fromResults.app_user?.data as { is_tenant_admin?: boolean } | null)?.is_tenant_admin
            ),
            error: null,
          })
        : rpcMock(fn, args),
  };
}

const createServerClientMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () => createServerClientMock(),
}));

/** Cookie mutável — cada teste ajusta `cookieValue` antes de chamar a função. */
let cookieValue: string | undefined;
vi.mock("next/headers", () => ({
  cookies: () => ({
    get: () => (cookieValue === undefined ? undefined : { value: cookieValue }),
    set: () => {},
    delete: () => {},
  }),
}));

const REDIRECT_SENTINEL = Symbol("NEXT_REDIRECT");
const redirectMock = vi.fn((path: string) => {
  throw REDIRECT_SENTINEL;
});
vi.mock("next/navigation", () => ({
  redirect: (path: string) => redirectMock(path),
}));

import { listAccessibleObras, requireActiveObra } from "../auth";

// ----------------------------------------------------------------------------

const USER = { id: "user-1" };

describe("listAccessibleObras — is_tenant_admin fallback (T-11.4c + T-O0)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserMock.mockResolvedValue({ data: { user: USER } });
  });

  // ------------------------------------------------------------------------
  // Sem usuário
  // ------------------------------------------------------------------------

  it("sem usuário logado → retorna null", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    createServerClientMock.mockResolvedValue(buildSupabase({}));

    const result = await listAccessibleObras();

    expect(result).toBeNull();
  });

  // ------------------------------------------------------------------------
  // Com memberships diretas (caminho normal)
  // ------------------------------------------------------------------------

  it("com memberships → retorna obras com role do membership e projeto_nome do JOIN", async () => {
    createServerClientMock.mockResolvedValue(
      buildSupabase({
        projeto_membership: {
          data: [
            { projeto_id: "p1", role: "gestor" },
            { projeto_id: "p2", role: "operador" },
          ],
          error: null,
        },
        obra: {
          data: [
            {
              id: "o1",
              nome: "Recape KM 100-150",
              codigo: "RC-100",
              projeto_id: "p1",
              projeto: { nome: "Cliente Exemplo — ABC", codigo: "ECV" },
            },
            {
              id: "o2",
              nome: "Obra Norte",
              codigo: null,
              projeto_id: "p2",
              projeto: { nome: "EcoNorte", codigo: "ENC" },
            },
          ],
          error: null,
        },
      })
    );

    const result = await listAccessibleObras();

    expect(result).toEqual([
      {
        id: "o1",
        nome: "Recape KM 100-150",
        codigo: "RC-100",
        role: "gestor",
        projeto_id: "p1",
        projeto_nome: "Cliente Exemplo — ABC",
        projeto_codigo: "ECV",
      },
      {
        id: "o2",
        nome: "Obra Norte",
        codigo: null,
        role: "operador",
        projeto_id: "p2",
        projeto_nome: "EcoNorte",
        projeto_codigo: "ENC",
      },
    ]);
  });

  // ------------------------------------------------------------------------
  // Fallback sem membership — T-11.4 (c): checar is_tenant_admin
  // ------------------------------------------------------------------------

  it("sem memberships + is_tenant_admin=true → role: admin", async () => {
    createServerClientMock.mockResolvedValue(
      buildSupabase({
        projeto_membership: { data: [], error: null },
        projeto: {
          data: [{ id: "p1", nome: "Concessão Tenant", codigo: "CT" }],
          error: null,
        },
        app_user: { data: { is_tenant_admin: true }, error: null },
        obra: {
          data: [
            {
              id: "o1",
              nome: "Obra Tenant",
              codigo: "OT",
              projeto_id: "p1",
              projeto: { nome: "Concessão Tenant", codigo: "CT" },
            },
          ],
          error: null,
        },
      })
    );

    const result = await listAccessibleObras();

    expect(result).toHaveLength(1);
    expect(result![0].role).toBe("admin");
  });

  it("sem memberships + is_tenant_admin=false → role: operador (NÃO admin)", async () => {
    createServerClientMock.mockResolvedValue(
      buildSupabase({
        projeto_membership: { data: [], error: null },
        projeto: {
          data: [{ id: "p1", nome: "Concessão Tenant", codigo: "CT" }],
          error: null,
        },
        app_user: { data: { is_tenant_admin: false }, error: null },
        obra: {
          data: [
            {
              id: "o1",
              nome: "Obra Tenant",
              codigo: "OT",
              projeto_id: "p1",
              projeto: { nome: "Concessão Tenant", codigo: "CT" },
            },
          ],
          error: null,
        },
      })
    );

    const result = await listAccessibleObras();

    expect(result).toHaveLength(1);
    // KEY: antes era "admin" hardcoded; agora é "operador"
    expect(result![0].role).toBe("operador");
  });

  it("sem memberships + app_user não encontrado → role: operador (safe default)", async () => {
    createServerClientMock.mockResolvedValue(
      buildSupabase({
        projeto_membership: { data: [], error: null },
        projeto: {
          data: [{ id: "p1", nome: "Concessão Tenant", codigo: "CT" }],
          error: null,
        },
        app_user: { data: null, error: null },
        obra: {
          data: [
            {
              id: "o1",
              nome: "Obra Tenant",
              codigo: "OT",
              projeto_id: "p1",
              projeto: { nome: "Concessão Tenant", codigo: "CT" },
            },
          ],
          error: null,
        },
      })
    );

    const result = await listAccessibleObras();

    expect(result).toHaveLength(1);
    expect(result![0].role).toBe("operador");
  });

  // ------------------------------------------------------------------------
  // D-B (validação em produção, 2026-09-28): papel por projeto é o menor
  // privilégio pra quem é convidado, mas o admin do cliente continua vendo
  // TODAS as concessões — mesmo tendo membership em alguma delas.
  // ------------------------------------------------------------------------

  function supabaseComSpyDeObra(isTenantAdmin: boolean, obraIn: Mock<(ids: string[]) => void>) {
    const base = buildSupabase({
      projeto_membership: { data: [{ projeto_id: "p1", role: "gestor" }], error: null },
      projeto: {
        data: [
          { id: "p1", nome: "Concessão 1", codigo: "C1" },
          { id: "p2", nome: "Concessão 2 (criada depois)", codigo: "C2" },
        ],
        error: null,
      },
      app_user: { data: { is_tenant_admin: isTenantAdmin }, error: null },
    });
    const obras = [
      { id: "o1", nome: "Obra 1", codigo: null, projeto_id: "p1", projeto: { nome: "Concessão 1", codigo: "C1" } },
      { id: "o2", nome: "Obra 2", codigo: null, projeto_id: "p2", projeto: { nome: "Concessão 2 (criada depois)", codigo: "C2" } },
    ];
    return {
      ...base,
      from: (table: string) =>
        table === "obra"
          ? {
              select: () => ({
                in: (_col: string, ids: string[]) => {
                  obraIn(ids);
                  return makeChain({ data: obras.filter((o) => ids.includes(o.projeto_id)), error: null });
                },
              }),
            }
          : base.from(table),
    };
  }

  it("tenant admin COM membership em 1 projeto enxerga obras de todos os projetos do tenant", async () => {
    const obraIn = vi.fn();
    createServerClientMock.mockResolvedValue(supabaseComSpyDeObra(true, obraIn));

    const result = await listAccessibleObras();

    expect(obraIn).toHaveBeenCalledWith(["p1", "p2"]);
    expect(result!.map((o) => [o.id, o.role])).toEqual([
      ["o1", "gestor"],
      ["o2", "admin"],
    ]);
  });

  it("não-admin com membership em 1 projeto continua restrito a ele", async () => {
    const obraIn = vi.fn();
    createServerClientMock.mockResolvedValue(supabaseComSpyDeObra(false, obraIn));

    const result = await listAccessibleObras();

    expect(obraIn).toHaveBeenCalledWith(["p1"]);
    expect(result!.map((o) => o.id)).toEqual(["o1"]);
  });
});

// ----------------------------------------------------------------------------
// requireActiveObra — T-45 (defesa em profundidade: valida user_has_obra())
// ----------------------------------------------------------------------------

describe("requireActiveObra — T-45", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cookieValue = undefined;
    createServerClientMock.mockResolvedValue(buildSupabase({}));
  });

  it("sem cookie → redireciona para /obras sem chamar RPC", async () => {
    cookieValue = undefined;

    await expect(requireActiveObra()).rejects.toBe(REDIRECT_SENTINEL);

    expect(redirectMock).toHaveBeenCalledWith("/obras");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("cookie aponta para obra que o usuário acessa (user_has_obra=true) → retorna obraId", async () => {
    cookieValue = "obra-a";
    rpcMock.mockResolvedValue({ data: true, error: null });

    const result = await requireActiveObra();

    expect(result).toBe("obra-a");
    expect(rpcMock).toHaveBeenCalledWith("user_has_obra", { p_obra: "obra-a" });
    expect(redirectMock).not.toHaveBeenCalled();
  });

  it("cookie forjado para obra de outro tenant (user_has_obra=false) → redireciona para /obras", async () => {
    cookieValue = "obra-de-outro-tenant";
    rpcMock.mockResolvedValue({ data: false, error: null });

    await expect(requireActiveObra()).rejects.toBe(REDIRECT_SENTINEL);

    expect(redirectMock).toHaveBeenCalledWith("/obras");
  });

  it("RPC retorna erro (ex.: obra_id inválido) → trata como sem acesso, redireciona", async () => {
    cookieValue = "obra-invalida";
    rpcMock.mockResolvedValue({ data: null, error: { message: "invalid input syntax for type uuid" } });

    await expect(requireActiveObra()).rejects.toBe(REDIRECT_SENTINEL);

    expect(redirectMock).toHaveBeenCalledWith("/obras");
  });
});
