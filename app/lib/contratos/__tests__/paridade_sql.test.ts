/**
 * Paridade TypeScript × banco das unidades de serviço (SEC-5 item 5).
 * A fonte é a migration 0270 (`db/migrations/0270_contratos.sql`): o CHECK da tabela e a conferência da função de importação.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { MIGRATIONS_DIR, literais } from "@/lib/__tests__/base_sql";
import { UNIDADES_SERVICO } from "../schema";

const SQL = readFileSync(join(MIGRATIONS_DIR, "0270_contratos.sql"), "utf8");

describe("contratos: TypeScript × banco", () => {
  it("UNIDADES_SERVICO igual ao CHECK da 0270", () => {
    const m = /constraint contrato_servico_unidade_check check \(([^\n]*)/i.exec(SQL);
    if (!m) throw new Error("Restrição contrato_servico_unidade_check não achada na 0270");
    expect([...UNIDADES_SERVICO].sort()).toEqual([...new Set(literais(m[1]))].sort());
  });

  it("a função de importação aceita as mesmas unidades", () => {
    const m = /if v_un is null or v_un not in \(([^)]*)\)/i.exec(SQL);
    if (!m) throw new Error("Conferência de unidade não achada em contrato_importar_servicos");
    expect([...UNIDADES_SERVICO].sort()).toEqual([...new Set(literais(m[1]))].sort());
  });
});
