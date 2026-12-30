import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/**
 * 0231: reserva de códigos de testemunho. Reservar = escrever na concessão (`podeEscreverConcessao`, operador, gestor ou
 * administrador); anular = gestor ou administrador (`podeAnularCodigoTestemunho`). Botão e action usam estas funções, que
 * espelham as do banco. A regra por papel é provada em banco (C1403 a C1411); aqui, o contrato das funções e a paridade
 * dos números com a migration.
 */
const rpcMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ rpc: rpcMock }),
}));
vi.mock("next/headers", () => ({
  cookies: () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { podeAnularCodigoTestemunho } from "../auth";
import { DIAS_SEM_USO, MAX_RESERVA_POR_VEZ, MOTIVO_ANULACAO_MAX } from "@/lib/domain/testemunho/reserva";
import { MIGRATIONS_DIR } from "./base_sql";

const sql0231 = readFileSync(join(MIGRATIONS_DIR, readdirSync(MIGRATIONS_DIR).find((f) => f.startsWith("0231_"))!), "utf8");

describe("podeAnularCodigoTestemunho", () => {
  beforeEach(() => vi.clearAllMocks());

  it("passa a concessão ao banco", async () => {
    rpcMock.mockResolvedValue({ data: true, error: null });
    expect(await podeAnularCodigoTestemunho("p-1")).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("pode_anular_codigo_testemunho", { p_projeto: "p-1" });
  });

  it("sem concessão nega sem chamar o banco; banco que nega ou dá erro nega", async () => {
    expect(await podeAnularCodigoTestemunho("")).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
    rpcMock.mockResolvedValue({ data: false, error: null });
    expect(await podeAnularCodigoTestemunho("p-1")).toBe(false);
    rpcMock.mockResolvedValue({ data: true, error: { message: "boom" } });
    expect(await podeAnularCodigoTestemunho("p-1")).toBe(false);
  });
});

describe("paridade com a migration 0231", () => {
  it("o limite de 50 por vez e o de 500 caracteres do motivo são os do banco", () => {
    expect(sql0231).toContain(`p_quantidade > ${MAX_RESERVA_POR_VEZ}`);
    expect(sql0231).toContain(`char_length(p_motivo) > ${MOTIVO_ANULACAO_MAX}`);
    expect(sql0231).toContain(`char_length(anulado_motivo) <= ${MOTIVO_ANULACAO_MAX}`);
  });

  it("os 30 dias sem uso são regra do aplicativo (consulta), não do banco", () => {
    expect(DIAS_SEM_USO).toBe(30);
    expect(sql0231).not.toMatch(/interval '30 days'/);
  });

  it("quem reserva e quem anula: as funções do banco usam os papéis combinados", () => {
    expect(sql0231).toContain("public.pode_escrever_projeto(p_projeto)");
    expect(sql0231).toMatch(/pm\.role in \('owner', 'admin', 'gestor'\)/);
  });
});
