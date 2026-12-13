/**
 * Paridade TypeScript × banco da assunção de cliente pelo administrador da plataforma:
 * CHECKs de `platform_assuncao` e lista validada na função `platform_assumir_tenant`.
 */
import { describe, it, expect } from "vitest";
import { FIM_ASSUNCAO_TIPOS, MOTIVOS_ASSUNCAO } from "@/lib/platform/schema";
import { corpoDaFuncao, literais, literaisDaRestricao } from "./base_sql";

describe("platform_assuncao TypeScript × banco", () => {
  it("MOTIVOS_ASSUNCAO = CHECK motivo_tipo", () => {
    expect([...MOTIVOS_ASSUNCAO].sort()).toEqual(literaisDaRestricao("platform_assuncao_motivo_tipo_check").sort());
  });
  it("MOTIVOS_ASSUNCAO = lista validada na função platform_assumir_tenant", () => {
    const m = /p_motivo_tipo not in \(([^)]*)\)/.exec(corpoDaFuncao("platform_assumir_tenant"));
    expect(m).not.toBeNull();
    expect([...MOTIVOS_ASSUNCAO].sort()).toEqual(literais((m as RegExpExecArray)[1]).sort());
  });
  it("FIM_ASSUNCAO_TIPOS = CHECK fim_tipo", () => {
    expect([...FIM_ASSUNCAO_TIPOS].sort()).toEqual(literaisDaRestricao("platform_assuncao_fim_tipo_check").sort());
  });
});
