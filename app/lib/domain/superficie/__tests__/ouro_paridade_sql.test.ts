/**
 * O vetor de ouro do bloco SBL1 vale nos dois lados: o hexadecimal do teste TypeScript tem de aparecer,
 * letra por letra, na suíte de acesso (caso C1193) que o dá ao `fn_superficie_validar_bloco`.
 * Mudou o formato do bloco? Regerar o hexadecimal pelo `sf_bloco` do SQL e trocar nos dois lugares.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { OURO_HEX } from "./ouro";

const SUITE = readFileSync(join(__dirname, "../../../../../db/tests/rls_isolation_test.sql"), "utf8");

describe("vetor de ouro: TypeScript x suíte SQL", () => {
  it("o mesmo hexadecimal está no caso C1193", () => {
    const i = SUITE.indexOf("-- C1193");
    expect(i).toBeGreaterThan(0);
    expect(SUITE.slice(i)).toContain(`decode('${OURO_HEX}', 'hex')`);
  });
  it("tem 440 + 12 x 3 bytes", () => expect(OURO_HEX.length).toBe((440 + 12 * 3) * 2));
});
