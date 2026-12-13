/**
 * Paridade TypeScript × banco (SEC-5 item 5): SQLSTATEs da trava de período (`SQLSTATES_PERIODO`),
 * candidatos de período sem `cancelado` e a definição de "aplicação aberta" (inclui `quantidade_t > 0`).
 */
import { describe, it, expect } from "vitest";
import { SQLSTATES_PERIODO } from "@/lib/db/erro";
import { APLICACAO_STATUS_ABERTA } from "@/lib/trecho/aplicacao/schema";
import { baseSql, corpoDaFuncao } from "./base_sql";

describe("aplicação × período TypeScript × banco", () => {
  it("SQLSTATEs PM00x no banco = constante do erro.ts", () => {
    const noBanco = [...new Set([...baseSql().matchAll(/errcode\s*=\s*'(PM\d{3})'/gi)].map((m) => m[1]))].sort();
    expect(noBanco).toEqual([...SQLSTATES_PERIODO].sort());
  });

  it("candidatos a período excluem cancelado", () => {
    expect(corpoDaFuncao("fn_aplicacao_resolver_periodo")).toMatch(/status\s*<>\s*'cancelado'/);
  });

  it("aplicação aberta exige quantidade_t > 0", () => {
    expect(baseSql()).toMatch(/quantidade_t\s*>\s*0/);
  });

  it("status de aplicação aberta no banco = APLICACAO_STATUS_ABERTA", () => {
    const m = baseSql().match(/ap\.status\s+in\s*\(([^)]*)\)/i);
    expect(m).not.toBeNull();
    const noBanco = [...(m as RegExpMatchArray)[1].matchAll(/'([^']+)'/g)].map((x) => x[1]).sort();
    expect(noBanco).toEqual([...APLICACAO_STATUS_ABERTA].sort());
  });
});
