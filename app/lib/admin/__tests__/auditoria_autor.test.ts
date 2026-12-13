import { describe, it, expect, vi } from "vitest";

/**
 * T-209 (D6): o admin do cliente vê na auditoria o que o Master Admin fez,
 * com o autor "Suporte VDC (Master Admin)" — sem nome nem e-mail. Autor que
 * não resolve em `app_user` do cliente corrente é, por construção, de fora.
 */

const AUTOR_DO_CLIENTE = "11111111-1111-1111-1111-111111111111";
const AUTOR_DE_FORA = "22222222-2222-2222-2222-222222222222";

const LINHAS = [
  { id: "1", ts: "2026-11-14T10:00:00Z", acao: "UPDATE", entidade_tipo: "obra", entidade_id: "o1", user_id: AUTOR_DO_CLIENTE, antes: null, depois: null },
  { id: "2", ts: "2026-11-14T11:00:00Z", acao: "UPDATE", entidade_tipo: "obra", entidade_id: "o2", user_id: AUTOR_DE_FORA, antes: null, depois: null },
  { id: "3", ts: "2026-11-14T12:00:00Z", acao: "INSERT", entidade_tipo: "obra", entidade_id: "o3", user_id: null, antes: null, depois: null },
];

let falhaNaBuscaDeAutores = false;

function cadeia(resultado: unknown) {
  const c: Record<string, unknown> = {};
  for (const m of ["select", "order", "range", "eq", "gte", "lte", "in"]) c[m] = () => c;
  c.then = (ok: (v: unknown) => unknown) => Promise.resolve(resultado).then(ok);
  return c;
}

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: () =>
    Promise.resolve({
      from: (tabela: string) =>
        tabela === "auditoria"
          ? cadeia({ data: LINHAS, error: null, count: 3 })
          : cadeia(
              falhaNaBuscaDeAutores
                ? { data: null, error: { message: "timeout" } }
                : { data: [{ id: AUTOR_DO_CLIENTE, nome: "Carla", email: "c@cli.test" }] },
            ),
    }),
}));
vi.mock("@/lib/auth", () => ({ requireUser: vi.fn() }));
vi.mock("@/lib/supabase-admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/neon/usuarios", () => ({ estadosDeAuth: vi.fn() }));
vi.mock("@/lib/platform/queries", () => ({ getPlatformContexto: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { listAuditoria } from "../queries";
import { AUTOR_EXTERNO } from "../schema";

describe("listAuditoria — autor de fora do cliente", () => {
  it("rotula como Suporte VDC o autor que não é do cliente, mantém o nome do autor do cliente", async () => {
    const { linhas } = await listAuditoria({ pagina: 1, porPagina: 50 });
    expect(linhas.map((l) => l.autor_nome)).toEqual(["Carla", AUTOR_EXTERNO, null]);
    expect(AUTOR_EXTERNO).toBe("Suporte VDC (Master Admin)");
  });

  it("erro na busca de autores não atribui tudo ao Suporte VDC", async () => {
    falhaNaBuscaDeAutores = true;
    try {
      const { linhas } = await listAuditoria({ pagina: 1, porPagina: 50 });
      expect(linhas.map((l) => l.autor_nome)).toEqual([null, null, null]);
    } finally {
      falhaNaBuscaDeAutores = false;
    }
  });
});
