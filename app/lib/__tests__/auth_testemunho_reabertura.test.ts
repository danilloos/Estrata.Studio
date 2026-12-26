import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * 0232: reabrir um testemunho extraído por engano. Gestor ou administrador da concessão (`podeReabrirTestemunho`). Botão e
 * action usam esta função, que espelha `pode_reabrir_testemunho`. A regra por papel é provada em banco (C1423 a C1431);
 * aqui, o contrato da função e a paridade dos números e dos papéis com a migration.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeReabrirTestemunho } from "../auth";
import { MOTIVO_REABERTURA_MAX } from "@/lib/domain/testemunho/extracao";
import { MIGRATIONS_DIR } from "./base_sql";

const sql0232 = readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith("0232_"))!), "utf8");

describe("podeReabrirTestemunho", () => {
  beforeEach(() => vi.clearAllMocks());

  it("passa a concessão ao banco", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeReabrirTestemunho("p-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_reabrir_testemunho", { p_projeto: "p-1" });
  });

  it("sem concessão nega sem chamar o banco; banco que nega ou dá erro nega", async () => {
    expect(await podeReabrirTestemunho("")).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeReabrirTestemunho("p-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeReabrirTestemunho("p-1")).toBe(false);
  });
});

describe("paridade com a migration 0232", () => {
  it("o limite de 500 caracteres do motivo é o do banco", () => {
    expect(sql0232).toContain(`char_length(p_motivo) > ${MOTIVO_REABERTURA_MAX}`);
    expect(sql0232).toContain(`char_length(motivo) <= ${MOTIVO_REABERTURA_MAX}`);
  });

  it("quem reabre: a função do banco usa gestor, administrador da concessão e administrador do cliente", () => {
    expect(sql0232).toMatch(/pm\.role in \('owner', 'admin', 'gestor'\)/);
  });
});
