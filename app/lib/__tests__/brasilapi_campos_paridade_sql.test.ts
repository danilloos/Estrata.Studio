/**
 * Paridade TypeScript × banco da lista de campos da BrasilAPI que podem ser gravados.
 * O app reduz em `lib/domain/brasilapi.ts`; o banco reduz em `fn_brasilapi_reduzir` (gatilho + limpeza).
 */
import { describe, it, expect } from "vitest";
import { BRASILAPI_CAMPOS_GRAVADOS } from "@/lib/domain/brasilapi";
import { corpoDaFuncao, literais } from "./base_sql";

describe("campos da BrasilAPI TypeScript × banco", () => {
  it("fn_brasilapi_reduzir usa a mesma lista de BRASILAPI_CAMPOS_GRAVADOS", () => {
    const corpo = corpoDaFuncao("fn_brasilapi_reduzir");
    const m = /e\.key\s*=\s*any\s*\(\s*array\[([^\]]*)\]/.exec(corpo);
    expect(m).not.toBeNull();
    expect(literais((m as RegExpExecArray)[1]).sort()).toEqual([...BRASILAPI_CAMPOS_GRAVADOS].sort());
  });
});
