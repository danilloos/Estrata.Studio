import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * `podeRegistrarAplicacao(obra)` espelha `pode_registrar_aplicacao(obra)` (migration 0187): administrador do cliente,
 * ou owner/admin/gestor/operador/apontador/fiscal_usina da obra. O botão "Registrar aplicação" e a action usam a mesma
 * função; erro na RPC nega. A regra por papel é provada em banco (casos C766 a C772 da suíte de acesso).
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { podeRegistrarAplicacao } from "../auth";
import { USER_ROLES } from "@/lib/admin/schema";
import { MIGRATIONS_DIR, literais } from "./base_sql";

// A lista de papéis do BANCO (0187), lida do texto da migration: o "banco" simulado abaixo responde por ela.
const sql = readFileSync(join(MIGRATIONS_DIR, "0187_registrar_aplicacao_apontador_fiscal.sql"), "utf8");
const papeisDoBanco = literais(/pm\.role\s+in\s*\(([^)]*)\)/i.exec(sql)![1]);

describe("podeRegistrarAplicacao", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chama a função do banco com a obra", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeRegistrarAplicacao("o-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_registrar_aplicacao", { p_obra: "o-1" });
  });

  it("nega quando o banco nega ou dá erro", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeRegistrarAplicacao("o-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeRegistrarAplicacao("o-1")).toBe(false);
  });
});

describe("podeRegistrarAplicacao por papel (o banco simulado responde pela lista da 0187)", () => {
  // Papel do usuário na obra (null = sem vínculo) e se é administrador do cliente.
  const banco = (papel: string | null, adminCliente = false) =>
    rpcMock.mockImplementation(async () => ({ data: adminCliente || (papel !== null && papeisDoBanco.includes(papel)), error: null }));

  beforeEach(() => vi.clearAllMocks());

  for (const papel of ["owner", "admin", "gestor", "operador", "apontador", "fiscal_usina"]) {
    it(`${papel}: sim`, async () => {
      expect(USER_ROLES).toContain(papel);
      banco(papel);
      expect(await podeRegistrarAplicacao("o-1")).toBe(true);
    });
  }

  it("leitor: não", async () => {
    expect(USER_ROLES).toContain("leitor");
    banco("leitor");
    expect(await podeRegistrarAplicacao("o-1")).toBe(false);
  });

  it("papel desconhecido: não", async () => {
    banco("papel_que_nao_existe");
    expect(await podeRegistrarAplicacao("o-1")).toBe(false);
  });

  it("sem vínculo com a obra: não", async () => {
    banco(null);
    expect(await podeRegistrarAplicacao("o-1")).toBe(false);
  });

  it("administrador do cliente: sim, mesmo sem papel na obra", async () => {
    banco(null, true);
    expect(await podeRegistrarAplicacao("o-1")).toBe(true);
  });

  it("todo papel do sistema está coberto: só leitor fica de fora", () => {
    expect(USER_ROLES.filter((r) => !papeisDoBanco.includes(r))).toEqual(["leitor"]);
  });
});
