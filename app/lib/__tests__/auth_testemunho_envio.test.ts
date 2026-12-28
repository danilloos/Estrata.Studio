import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * 0244: retirar peça e cancelar envio ao laboratório. Gestor ou administrador da concessão (`podeCancelarRemessa`). Botão e
 * action usam esta função, que espelha `pode_cancelar_remessa`. A regra por papel é provada em banco (C1524 a C1530);
 * aqui, o contrato da função e a paridade dos limites com a migration.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeCancelarRemessa } from "../auth";
import { MAX_CAIXAS, MAX_TESTEMUNHOS, MOTIVO_ENVIO_MAX, OBSERVACAO_MAX, TRANSPORTADO_POR_MAX } from "@/lib/domain/testemunho/envio";
import { MIGRATIONS_DIR } from "./base_sql";

const sql = readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith("0244_"))!), "utf8");

describe("podeCancelarRemessa", () => {
  beforeEach(() => vi.clearAllMocks());

  it("passa a concessão ao banco", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeCancelarRemessa("p-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_cancelar_remessa", { p_projeto: "p-1" });
  });

  it("sem concessão nega sem chamar o banco; banco que nega ou dá erro nega", async () => {
    expect(await podeCancelarRemessa("")).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeCancelarRemessa("p-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeCancelarRemessa("p-1")).toBe(false);
  });
});

describe("paridade com a migration 0244", () => {
  it("os limites da tela são os do banco", () => {
    expect(sql).toContain(`char_length(p_transportado_por) > ${TRANSPORTADO_POR_MAX}`);
    expect(sql).toContain(`char_length(p_observacao) > ${OBSERVACAO_MAX}`);
    expect(sql).toContain(`char_length(p_motivo) > ${MOTIVO_ENVIO_MAX}`);
    expect(sql).toContain(`v_total not between 1 and ${MAX_TESTEMUNHOS}`);
    expect(sql).toContain(`x.caixa not between 1 and ${MAX_CAIXAS}`);
  });

  it("as frases que a tela reconhece são as que o banco escreve", () => {
    expect(sql).toContain("'É o último testemunho do envio");
    expect(sql).toContain("'Este envio já foi cancelado");
  });
});
