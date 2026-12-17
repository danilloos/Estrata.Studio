import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * 0204 (fatias 5 e 6): `podeGerirAplicacao(obra)` espelha `pode_gerir_aplicacao(obra)` (administrador do cliente ou
 * owner/admin/gestor da obra): cadastro manual, reabrir e decidir pendência. `podeFecharAplicacao(aplicação)` espelha
 * `pode_fechar_aplicacao` (quem abriu, gestor, administrador). Botão e action usam a mesma função; erro na RPC nega.
 * A regra por papel é provada em banco (C1001 a C1011 da suíte de acesso). Substitui o teste de `podeRegistrarAplicacao`
 * (0187), função removida: o cadastro direto passou a ser só do gestor.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { podeFecharAplicacao, podeGerirAplicacao } from "../auth";
import { USER_ROLES } from "@/lib/admin/schema";
import { MIGRATIONS_DIR, literais } from "./base_sql";

// Papéis do BANCO (0204), lidos do texto da migration: o "banco" simulado abaixo responde por eles.
const arquivo = readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith("0204_"))!;
const sql = readFileSync(join(MIGRATIONS_DIR, arquivo), "utf8");
const papeisDoBanco = literais(/pm\.role\s+in\s*\(([^)]*)\)/i.exec(sql)![1]);

describe("podeGerirAplicacao", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chama a função do banco com a obra", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeGerirAplicacao("o-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_gerir_aplicacao", { p_obra: "o-1" });
  });

  it("nega quando o banco nega ou dá erro", async () => {
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeGerirAplicacao("o-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeGerirAplicacao("o-1")).toBe(false);
  });
});

describe("podeGerirAplicacao por papel (o banco simulado responde pela lista da 0204)", () => {
  const banco = (papel: string | null, adminCliente = false) =>
    rpcMock.mockImplementation(async () => ({ data: adminCliente || (papel !== null && papeisDoBanco.includes(papel)), error: null }));

  beforeEach(() => vi.clearAllMocks());

  for (const papel of ["owner", "admin", "gestor"]) {
    it(`${papel}: sim`, async () => {
      expect(USER_ROLES).toContain(papel);
      banco(papel);
      expect(await podeGerirAplicacao("o-1")).toBe(true);
    });
  }

  for (const papel of ["operador", "apontador", "fiscal_usina", "leitor"]) {
    it(`${papel}: não (envia para o gestor decidir)`, async () => {
      expect(USER_ROLES).toContain(papel);
      banco(papel);
      expect(await podeGerirAplicacao("o-1")).toBe(false);
    });
  }

  it("sem vínculo com a obra: não", async () => {
    banco(null);
    expect(await podeGerirAplicacao("o-1")).toBe(false);
  });

  it("administrador do cliente: sim, mesmo sem papel na obra", async () => {
    banco(null, true);
    expect(await podeGerirAplicacao("o-1")).toBe(true);
  });
});

describe("podeFecharAplicacao", () => {
  beforeEach(() => vi.clearAllMocks());

  it("chama a função do banco com a aplicação", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeFecharAplicacao("a-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_fechar_aplicacao", { p_aplicacao: "a-1" });
  });

  it("sem id, banco negando ou erro na RPC: nega", async () => {
    expect(await podeFecharAplicacao(null)).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeFecharAplicacao("a-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeFecharAplicacao("a-1")).toBe(false);
  });
});
